/**
 * The plugin's code. It follows the machines, the workspaces, the sessions and the pane
 * with the keyboard, keeps what the sidebar shows, and sends it to the open sidebar
 * whenever it changes. The view asks it to act: to show a pane, open a workspace or a
 * server's session, add a workspace or a terminal, and pin a row.
 */

import { build, freeName, type HostIn, type SessionIn, settingsOf, type Told, type WorkspaceIn } from "./model.ts";
import { CALLS, EVENTS, type Focus, type Settings, type Snapshot, VIEWS } from "./shared.ts";

/** Any value that can be written as JSON, as the application passes them. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Where pinned rows are kept, by their keys. */
const PINNED_KEY = "pinned";

/** How long changes that come together are gathered before the view is told once. */
const GATHER_MS = 50;

/** Session reports after which the list of sessions is read again. */
const RELIST = new Set(["exit", "title", "place", "foreground", "program_status"]);

/** The panel's full id, as `lume.panel.*` names it. */
const PANEL = `${lume.self.id}.${VIEWS.sidebar}`;

let told: Told = { hosts: [], workspaces: [], sessions: [], focus: null };
let settings: Settings = settingsOf(null);
let pinned: string[] = [];
let revision = 0;
/** The sidebar's open views, by instance: one per window that shows the panel. */
const open = new Set<string>();
let gathering: number | null = null;

function snapshot(): Snapshot {
  return { revision, hosts: build(told), focus: told.focus, pinned, settings };
}

/** Tells the open sidebar what it shows, once for changes that come together. */
function publish(): void {
  revision += 1;
  if (open.size === 0 || gathering !== null) return;
  gathering = lume.timers.setTimeout(() => {
    gathering = null;
    lume.views.post(VIEWS.sidebar, EVENTS.snapshot, snapshot() as unknown as Json).catch(() => undefined);
  }, GATHER_MS);
}

function note(what: string): (error: unknown) => void {
  return (error) => lume.log.warn(`${what} could not be read`, error);
}

async function readSessions(): Promise<void> {
  told = { ...told, sessions: (await lume.sessions.list()) as unknown as SessionIn[] };
  publish();
}

/** Reads everything again: at the start, and whenever a view opens. */
async function readAll(): Promise<void> {
  const [hosts, workspaces, sessions, focus] = await Promise.all([
    lume.hosts.list().catch((error: unknown) => (note("the hosts")(error), told.hosts)),
    lume.workspace.list().catch((error: unknown) => (note("the workspaces")(error), told.workspaces)),
    lume.sessions.list().catch((error: unknown) => (note("the sessions")(error), told.sessions)),
    lume.panes.focused().catch((error: unknown) => (note("the focus")(error), told.focus)),
  ]);
  told = {
    hosts: hosts as unknown as HostIn[],
    workspaces: workspaces as unknown as WorkspaceIn[],
    sessions: sessions as unknown as SessionIn[],
    focus: (focus ?? null) as Focus | null,
  };
  publish();
}

lume.workspace.onListChange((workspaces) => {
  told = { ...told, workspaces: workspaces as unknown as WorkspaceIn[] };
  // Opening or closing a workspace brings or takes its sessions.
  readSessions().catch(note("the sessions"));
  publish();
});

lume.hosts.onChange((hosts) => {
  told = { ...told, hosts: hosts as unknown as HostIn[] };
  publish();
});

lume.panes.onFocus((focus) => {
  told = { ...told, focus: (focus ?? null) as Focus | null };
  // A pane that has the keyboard may be one that was not there when sessions were read.
  readSessions().catch(note("the sessions"));
  publish();
});

lume.sessions.onEvent((report) => {
  if (RELIST.has(report.kind)) readSessions().catch(note("the sessions"));
});

lume.settings.onChange((given) => {
  settings = settingsOf(given);
  publish();
});

lume.settings
  .get()
  .then((given) => {
    settings = settingsOf(given);
    publish();
  })
  .catch(note("the settings"));

lume.kv
  .get(PINNED_KEY)
  .then((stored) => {
    pinned = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === "string") : [];
    publish();
  })
  .catch(note("the pinned rows"));

lume.views.onOpen((view) => {
  open.add(view.instance);
  readAll().catch(note("what the sidebar shows"));
});

lume.views.onClose((view) => {
  open.delete(view.instance);
});

// A view that opened before this code started was not heard opening.
lume.views
  .instances(VIEWS.sidebar)
  .then((instances) => {
    for (const one of instances) open.add(one.instance);
    if (instances.length > 0) readAll().catch(note("what the sidebar shows"));
  })
  .catch(note("the open views"));

/** A text argument a view gave, or a failure saying which is missing. */
function text(args: Json, key: string): string {
  const value = (args as Record<string, Json> | null)?.[key];
  if (typeof value !== "string" || value === "") {
    throw new lume.LumeError("invalid", `the call needs \`${key}\``);
  }
  return value;
}

lume.views.handle(CALLS.snapshot, () => snapshot() as unknown as Json);

lume.views.handle(CALLS.activate, async (args) => {
  await lume.layout.apply({ type: "focus", target: { type: "pane", pane: text(args, "pane") } });
});

lume.views.handle(CALLS.openWorkspace, async (args) => {
  await lume.commands.execute("lume.workspace.switch", { name: text(args, "name") });
});

lume.views.handle(CALLS.showRex, (args, from) => {
  const host = text(args, "host");
  const session = (args as Record<string, Json> | null)?.["session"];
  // The first time, the user is asked whether the plugin may: that is not waited for
  // here, and what goes wrong is said in the view.
  lume.hosts
    .show(host, typeof session === "string" ? session : undefined)
    .catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      lume.views.post(from.instance, EVENTS.problem, message).catch(() => undefined);
    });
  return null;
});

lume.views.handle(CALLS.openFolder, async () => {
  await lume.commands.execute("lume.workspace.open-folder");
});

lume.views.handle(CALLS.emptyWorkspace, async (args) => {
  const host = text(args, "host");
  const found = told.hosts.find((one) => one.id === host);
  if (found?.kind === "rex") {
    await lume.hosts.show(host);
    return;
  }
  if (found?.kind !== "local") {
    throw new lume.LumeError("invalid", `workspaces are not added on ${found?.label ?? host} from here`);
  }
  const workspaces = await lume.workspace.list();
  await lume.commands.execute("lume.workspace.new", {
    name: freeName(workspaces.map((workspace) => workspace.name)),
  });
});

lume.views.handle(CALLS.newTerminal, async (args) => {
  const name = text(args, "name");
  // The new tab is the workspace in use's: that one is put on show first.
  const inUse = told.workspaces.find((one) => one.current)?.name;
  if (inUse !== name) await lume.commands.execute("lume.workspace.switch", { name });
  await lume.commands.execute("lume.tab.new");
});

lume.views.handle(CALLS.pin, async (args) => {
  const key = text(args, "key");
  const on = (args as Record<string, Json> | null)?.["on"] === true;
  pinned = on ? [...pinned.filter((one) => one !== key), key] : pinned.filter((one) => one !== key);
  await lume.kv.set(PINNED_KEY, pinned);
  publish();
});

lume.commands.register("toggle", async () => {
  await lume.commands.execute("lume.panel.toggle", { panel: PANEL });
});
