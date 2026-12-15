/**
 * The plugin's code. It follows the machines, the workspaces, the sessions and the pane
 * with the keyboard, keeps what the sidebar shows, and sends it to the open sidebar
 * whenever it changes. The view asks it to act: to show a pane, open a workspace or a
 * server's session, add a workspace or a terminal, and pin a row.
 */

import {
  type AgentIn,
  build,
  freeName,
  type HostIn,
  type PaneIn,
  placesOf,
  type ReviewerIn,
  type PullIn,
  pullsOf,
  type RepoIn,
  type SessionIn,
  settingsOf,
  tileOf,
  type Told,
  type WorkspaceIn,
} from "./model.ts";
import {
  AGENTS,
  CALLS,
  EVENTS,
  type Focus,
  type NewChoice,
  GIT,
  GIT_HIDDEN_MS,
  GIT_OPEN_MS,
  type Colour,
  isColour,
  markOf,
  PULL_MS,
  type Review,
  SETTING_KEYS,
  type Settings,
  type Snapshot,
  VIEWS,
} from "./shared.ts";

/** Any value that can be written as JSON, as the application passes them. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Where pinned rows are kept, by their keys. */
const PINNED_KEY = "pinned";
/** Where the colours the user gave workspaces are kept, by the workspace's key. */
const COLOURS_KEY = "colours";

/** How long changes that come together are gathered before the view is told once. */
const GATHER_MS = 50;

/** Session reports after which the list of sessions is read again. */
const RELIST = new Set(["exit", "title", "place", "foreground", "program_status"]);

/** The panel's full id, as `lume.panel.*` names it. */
const PANEL = `${lume.self.id}.${VIEWS.sidebar}`;

let told: Told = { hosts: [], workspaces: [], sessions: [], focus: null, panes: [], agents: null, git: null };
let settings: Settings = settingsOf(null);
let pinned: string[] = [];
let colours: Record<string, Colour> = {};
let revision = 0;
/** The sidebar's open views, by instance: one per window that shows the panel. */
const open = new Set<string>();
let gathering: number | null = null;

function snapshot(): Snapshot {
  return {
    revision,
    hosts: build(told),
    focus: told.focus,
    pinned,
    colours,
    settings,
    review,
    agents: told.agents === null ? "missing" : "on",
    git: told.git === null ? "missing" : "on",
  };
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

/** The agent sessions, or null where the Coding agents add-on is not there to ask. */
async function agentsNow(): Promise<AgentIn[] | null> {
  try {
    const listed = await lume.services.call(AGENTS.plugin, AGENTS.sessions);
    hearAgents();
    return Array.isArray(listed) ? (listed as unknown as AgentIn[]) : [];
  } catch {
    // Not installed, turned off or not allowed: agents are not listed, and asked for
    // again with the next change.
    return null;
  }
}

/** Reads the sessions again, with the panes they are in and the agents among them. */
async function readSessions(): Promise<void> {
  const [sessions, panes, agents] = await Promise.all([
    lume.sessions.list(),
    lume.workspace.panes().catch(() => told.panes),
    agentsNow(),
  ]);
  told = { ...told, sessions: sessions as unknown as SessionIn[], panes: panes as unknown as PaneIn[], agents };
  publish();
}

/** Reads the agents again, and the panes, a new chat's among them. */
async function readAgents(): Promise<void> {
  const [panes, agents] = await Promise.all([lume.workspace.panes().catch(() => told.panes), agentsNow()]);
  told = { ...told, panes: panes as unknown as PaneIn[], agents };
  publish();
}

/** Reads everything again: at the start, and whenever a view opens. */
async function readAll(): Promise<void> {
  const [hosts, workspaces, sessions, focus, panes, agents] = await Promise.all([
    lume.hosts.list().catch((error: unknown) => (note("the hosts")(error), told.hosts)),
    lume.workspace.list().catch((error: unknown) => (note("the workspaces")(error), told.workspaces)),
    lume.sessions.list().catch((error: unknown) => (note("the sessions")(error), told.sessions)),
    lume.panes.focused().catch((error: unknown) => (note("the focus")(error), told.focus)),
    lume.workspace.panes().catch((error: unknown) => (note("the panes")(error), told.panes)),
    agentsNow(),
  ]);
  told = {
    hosts: hosts as unknown as HostIn[],
    workspaces: workspaces as unknown as WorkspaceIn[],
    sessions: sessions as unknown as SessionIn[],
    focus: (focus ?? null) as Focus | null,
    panes: panes as unknown as PaneIn[],
    agents,
    git: told.git,
  };
  publish();
  readGit().catch(note("git"));
}

// Git.

/** How the review by session stands, as Git review last said; null where it can't say. */
let review: Review | null = null;
let hearingReview = false;

/** Reads how the review by session stands: the sessions' changed files, summed by key. */
async function reviewNow(): Promise<Review | null> {
  try {
    const told = (await lume.services.call(GIT.plugin, GIT.reviewState)) as unknown as {
      open?: unknown;
      filter?: unknown;
      sessions?: unknown;
    } | null;
    if (!hearingReview) {
      hearingReview = true;
      try {
        lume.services.onEvent(GIT.plugin, GIT.review, () => {
          readGit().catch(note("git"));
        });
      } catch (error) {
        hearingReview = false;
        note("the review's changes")(error);
      }
    }
    const sessions: Record<string, { files: number; open: number }> = {};
    for (const one of Array.isArray(told?.sessions) ? told.sessions : []) {
      const entry = one as { key?: unknown; files?: unknown; open?: unknown };
      if (typeof entry.key !== "string" || typeof entry.files !== "number" || typeof entry.open !== "number") continue;
      const before = sessions[entry.key] ?? { files: 0, open: 0 };
      sessions[entry.key] = { files: before.files + entry.files, open: before.open + entry.open };
    }
    return { open: told?.open === true, filter: typeof told?.filter === "string" ? told.filter : null, sessions };
  } catch {
    // A Git review without the review by session says nothing of it.
    return null;
  }
}

/** The agents Git review asked to review; none where it can't say. */
async function reviewersNow(): Promise<ReviewerIn[]> {
  try {
    const listed = await lume.services.call(GIT.plugin, GIT.reviewers);
    return (Array.isArray(listed) ? listed : []).filter(
      (one): one is ReviewerIn & Json =>
        typeof one === "object" && one !== null && typeof (one as { pane?: unknown }).pane === "string",
    ) as unknown as ReviewerIn[];
  } catch {
    return [];
  }
}

let gitReading: Promise<void> | null = null;
let gitAgain = false;
let pullsAsked = "";
let pullsAt = 0;
let hearingGit = false;

/** Listens for Git review saying a repository changed, once it was there to be asked. */
function hearGit(): void {
  if (hearingGit) return;
  hearingGit = true;
  try {
    lume.services.onEvent(GIT.plugin, GIT.status, () => {
      readGit().catch(note("git"));
    });
  } catch (error) {
    hearingGit = false;
    note("git's changes")(error);
  }
}

function present<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined && typeof value === "object";
}

/** The pull requests of the branches there are: asked again when a branch changes, or after a while. */
async function pullsNow(repos: readonly RepoIn[]): Promise<readonly PullIn[]> {
  const asks = pullsOf(repos);
  const asked = JSON.stringify(asks);
  if (asked === pullsAsked && Date.now() - pullsAt < PULL_MS) return told.git?.pulls ?? [];
  pullsAsked = asked;
  pullsAt = Date.now();
  if (asks.length === 0) return [];
  try {
    const listed = await lume.services.call(GIT.plugin, GIT.pull, { places: asks as unknown as Json });
    return (Array.isArray(listed) ? listed : []).filter(present) as unknown as PullIn[];
  } catch {
    return [];
  }
}

/** Asks Git review about the workspaces' repositories; one reading at a time. */
function readGit(): Promise<void> {
  if (gitReading) {
    gitAgain = true;
    return gitReading;
  }
  gitReading = readGitNow().finally(() => {
    gitReading = null;
    if (gitAgain) {
      gitAgain = false;
      readGit().catch(note("git"));
    }
  });
  return gitReading;
}

async function readGitNow(): Promise<void> {
  let repos: RepoIn[];
  try {
    const listed = await lume.services.call(GIT.plugin, GIT.status, { places: placesOf(told) as unknown as Json });
    hearGit();
    repos = (Array.isArray(listed) ? listed : []).filter(present) as unknown as RepoIn[];
  } catch {
    // Not installed, turned off or not allowed: git is not shown, and asked for again later.
    pullsAsked = "";
    if (told.git !== null || review !== null) {
      told = { ...told, git: null };
      review = null;
      publish();
    }
    return;
  }
  const [pulls, reviewed, asked] = await Promise.all([pullsNow(repos), reviewNow(), reviewersNow()]);
  const next = { repos, pulls };
  if (
    JSON.stringify(next) === JSON.stringify(told.git) &&
    JSON.stringify(reviewed) === JSON.stringify(review) &&
    JSON.stringify(asked) === JSON.stringify(told.reviewers ?? [])
  ) {
    return;
  }
  told = { ...told, git: next, reviewers: asked };
  review = reviewed;
  publish();
}

let gitTimer: number | null = null;

/** Asks git again every little while: more often while the sidebar is on show. */
function pollGit(): void {
  if (gitTimer !== null) lume.timers.clearTimeout(gitTimer);
  gitTimer = lume.timers.setTimeout(
    () => {
      gitTimer = null;
      readGit()
        .catch(note("git"))
        .finally(pollGit);
    },
    open.size > 0 ? GIT_OPEN_MS : GIT_HIDDEN_MS,
  );
}

pollGit();

lume.workspace.onListChange((workspaces) => {
  told = { ...told, workspaces: workspaces as unknown as WorkspaceIn[] };
  readGit().catch(note("git"));
  // Opening or closing a workspace brings or takes its sessions.
  readSessions().catch(note("the sessions"));
  publish();
});

let hearing = false;

/**
 * Listens for Coding agents saying its sessions changed (the event names no more than
 * that), once it was there to be asked: one added later is heard from then on.
 */
function hearAgents(): void {
  if (hearing) return;
  hearing = true;
  try {
    lume.services.onEvent(AGENTS.plugin, AGENTS.sessions, () => {
      readAgents().catch(note("the agents"));
    });
  } catch (error) {
    hearing = false;
    note("the agents' changes")(error);
  }
}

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

/** Tells the settings page what the settings are now. */
function tellSettings(): void {
  lume.views.post(VIEWS.settings, EVENTS.settings, settings as unknown as Json).catch(() => undefined);
}

/**
 * Puts the sidebar where `position` says, in every window and in those that show it later.
 * At the start it is only moved, never opened or folded away: Lume keeps whether the user had it
 * open, and the code may have been started by the user's own toggle, which opening would undo.
 */
function place(position: Settings["position"], starting: boolean): void {
  if (starting && position === "hidden") return;
  lume.commands
    .execute("lume.panel.place", { panel: PANEL, area: position, open: !starting })
    .catch(note("where the sidebar goes"));
}

lume.settings.onChange((given) => {
  const before = settings.position;
  settings = settingsOf(given);
  if (settings.position !== before) place(settings.position, false);
  publish();
  tellSettings();
});

lume.settings
  .get()
  .then((given) => {
    settings = settingsOf(given);
    place(settings.position, true);
    publish();
    tellSettings();
  })
  .catch(note("the settings"));

lume.kv
  .get(PINNED_KEY)
  .then((stored) => {
    pinned = Array.isArray(stored) ? stored.filter((key): key is string => typeof key === "string") : [];
    publish();
  })
  .catch(note("the pinned rows"));

lume.kv
  .get(COLOURS_KEY)
  .then((stored) => {
    const kept = typeof stored === "object" && stored !== null && !Array.isArray(stored) ? stored : {};
    colours = Object.fromEntries(Object.entries(kept).filter((entry): entry is [string, Colour] => isColour(entry[1])));
    publish();
  })
  .catch(note("the workspaces' colours"));

/** Gives a workspace a colour, by its key, or takes its colour away (`null`) for its tint. */
async function colourSpace(key: string, colour: Colour | null): Promise<void> {
  const { [key]: _old, ...rest } = colours;
  colours = colour === null ? rest : { ...rest, [key]: colour };
  publish();
  await lume.kv.set(COLOURS_KEY, colours);
}

lume.views.onOpen((view) => {
  if (view.view === VIEWS.settings) {
    tellSettings();
    return;
  }
  open.add(view.instance);
  pollGit();
  readAll().catch(note("what the sidebar shows"));
});

lume.views.onClose((view) => {
  if (view.view === VIEWS.settings) return;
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

lume.views.handle(CALLS.settings, () => settings as unknown as Json);

// The settings page sets one setting at a time, in the configuration, as the user would.
lume.views.handle(CALLS.setSetting, async (args) => {
  const key = text(args, "key");
  if (!(SETTING_KEYS as readonly string[]).includes(key)) {
    throw new lume.LumeError("invalid", `the sidebar has no setting called ${key}`);
  }
  const value = (args as Record<string, Json> | null)?.["value"] ?? null;
  await lume.settings.set(key, value);
  return null;
});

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

// Asked for, not waited for: how the server stands then comes with the hosts' changes.
lume.views.handle(CALLS.connectHost, async (args) => {
  await lume.hosts.connect(text(args, "host"));
});

lume.views.handle(CALLS.unblockGit, async (args) => {
  const fix = (args as Record<string, Json> | null)?.["fix"];
  if (fix !== "allow" && fix !== "sign-in") throw new lume.LumeError("invalid", "the call needs `fix`");
  await lume.services.call(GIT.plugin, GIT.unblock, { machine: text(args, "machine"), how: fix });
  await readGit();
});

lume.views.handle(CALLS.openFolder, async (args) => {
  // The dialog opens on the host asked for, where that is a distribution of WSL.
  const host = (args as Record<string, Json> | null)?.["host"];
  const wsl = typeof host === "string" && told.hosts.some((one) => one.id === host && one.kind === "wsl");
  if (wsl) await lume.commands.execute("lume.workspace.open-folder", { host });
  else await lume.commands.execute("lume.workspace.open-folder");
});

lume.views.handle(CALLS.emptyWorkspace, async (args) => {
  const host = text(args, "host");
  const found = told.hosts.find((one) => one.id === host);
  if (found?.kind === "rex") {
    await lume.hosts.show(host);
    return;
  }
  if (found?.kind !== "local" && found?.kind !== "wsl") {
    throw new lume.LumeError("invalid", `workspaces are not added on ${found?.label ?? host} from here`);
  }
  const workspaces = await lume.workspace.list();
  // One of a distribution starts its terminals there, in its user's home.
  await lume.commands.execute("lume.workspace.new", {
    name: freeName(workspaces.map((workspace) => workspace.name)),
    ...(found.kind === "wsl" ? { host } : {}),
  });
});

// A workspace's menu. Renaming acts on the workspace in use, so the one asked for is put on show
// first. Deleting is asked of the user by Lume itself; their no is no failure of the sidebar's.
lume.views.handle(CALLS.renameWorkspace, async (args) => {
  const name = text(args, "name");
  const to = text(args, "to").trim();
  if (to === "" || to === name) return null;
  const inUse = told.workspaces.find((one) => one.current)?.name;
  if (inUse !== name) await lume.commands.execute("lume.workspace.switch", { name });
  await lume.commands.execute("lume.workspace.rename", { name: to });
  // Its colour goes with it to the new name.
  const colour = colours[`local:${name}`];
  if (colour !== undefined) {
    await colourSpace(`local:${name}`, null);
    await colourSpace(`local:${to}`, colour);
  }
  return null;
});

lume.views.handle(CALLS.spaceColour, async (args) => {
  const colour = (args as Record<string, Json> | null)?.["colour"];
  await colourSpace(text(args, "key"), isColour(colour) ? colour : null);
  return null;
});

lume.views.handle(CALLS.closeWorkspace, async (args) => {
  await lume.commands.execute("lume.workspace.close", { name: text(args, "name") });
  return null;
});

lume.views.handle(CALLS.deleteWorkspace, async (args) => {
  try {
    await lume.commands.execute("lume.workspace.delete", { name: text(args, "name") });
  } catch (error) {
    if (error instanceof lume.LumeError && error.code === "denied") return null;
    throw error;
  }
  // A workspace made later under the same name starts with its tint.
  if (colours[`local:${text(args, "name")}`] !== undefined) await colourSpace(`local:${text(args, "name")}`, null);
  return null;
});

/** Opens a terminal in a workspace. The new tab is the workspace in use's: that one is put on show first. */
async function newTerminal(name: string): Promise<void> {
  const inUse = told.workspaces.find((one) => one.current)?.name;
  if (inUse !== name) await lume.commands.execute("lume.workspace.switch", { name });
  await lume.commands.execute("lume.tab.new");
}

lume.views.handle(CALLS.newTerminal, async (args) => {
  await newTerminal(text(args, "name"));
});

/**
 * Where an agent of a workspace runs, as Coding agents is told it: the workspace's folder,
 * with the distribution of WSL it is in, since the agent runs there too.
 */
function agentPlace(name: string): { cwd?: string; machine?: string; label?: string } {
  const workspace = told.workspaces.find((one) => one.name === name);
  const root = typeof workspace?.root === "string" && workspace.root !== "" ? workspace.root : undefined;
  const machine = root !== undefined && workspace?.host?.startsWith("wsl:") ? workspace.host : undefined;
  const label = told.hosts.find((one) => one.id === machine)?.label ?? machine ?? "";
  return { ...(root !== undefined ? { cwd: root } : {}), ...(machine !== undefined ? { machine, label } : {}) };
}

/** One of the agents Coding agents says a new session can be, as it said it. */
function choiceOf(value: unknown): NewChoice | null {
  const one = value as Record<string, unknown> | null;
  if (typeof one !== "object" || one === null) return null;
  const { agent, profile, label, form, icon } = one;
  if (typeof agent !== "string" || typeof label !== "string" || (form !== "chat" && form !== "terminal")) return null;
  const mark = markOf(icon);
  const drawn = mark === undefined ? {} : { icon: mark };
  return { agent, label, form, tile: tileOf({ agent, label }).tile, ...(typeof profile === "string" ? { profile } : {}), ...drawn };
}

/** What a new session in a workspace can be besides a terminal: none where Coding agents can't say. */
async function choicesIn(name: string): Promise<NewChoice[]> {
  if (told.agents === null) return [];
  let answer: unknown;
  try {
    answer = await lume.services.call(AGENTS.plugin, AGENTS.starts, { workspace: name, ...agentPlace(name) });
  } catch (error) {
    // An older Coding agents, or one that could not look: the "+" opens a terminal.
    lume.log.warn("what a new session can be could not be read", error);
    return [];
  }
  const starts = (answer as { starts?: unknown } | null)?.starts;
  const choices: NewChoice[] = [];
  for (const one of Array.isArray(starts) ? starts : []) {
    const choice = choiceOf(one);
    if (choice !== null) choices.push(choice);
  }
  return choices;
}

// A workspace's "+" opens a terminal, as it always has, unless an agent could open there
// as well: then the view is told what, and offers it beside the terminal.
lume.views.handle(CALLS.add, async (args) => {
  const name = text(args, "name");
  const choices = await choicesIn(name);
  if (choices.length === 0) await newTerminal(name);
  return { choices } as unknown as Json;
});

lume.views.handle(CALLS.newSession, async (args) => {
  const name = text(args, "name");
  if (told.agents === null) {
    // Without the agents' add-on a new session in a workspace is a terminal.
    await newTerminal(name);
    return;
  }
  const asked = (args as Record<string, Json> | null) ?? {};
  const { agent, profile, form } = asked;
  if (form !== undefined && form !== "chat" && form !== "terminal") {
    throw new lume.LumeError("invalid", "a new session is shown as a chat or in a terminal");
  }
  const workspace = told.workspaces.find((one) => one.name === name);
  if (!workspace?.current) await lume.commands.execute("lume.workspace.switch", { name });
  await lume.services.call(AGENTS.plugin, AGENTS.start, {
    job: "sessions",
    ...(typeof profile === "string" ? { profile } : typeof agent === "string" ? { agent } : {}),
    ...(form !== undefined ? { form } : {}),
    ...agentPlace(name),
  });
});

lume.views.handle(CALLS.openUrl, async (args) => {
  const url = text(args, "url");
  if (!/^https:\/\//i.test(url)) throw new lume.LumeError("invalid", "only https addresses are opened");
  await lume.commands.execute("lume.app.open", { uri: url });
});

lume.views.handle(CALLS.reviewSession, async (args) => {
  const key = (args as Record<string, Json> | null)?.["key"];
  if (key !== null && typeof key !== "string") throw new lume.LumeError("invalid", "the call needs `key`, or null");
  await lume.services.call(GIT.plugin, GIT.reviewOpen, { session: key });
  await readGit();
});

lume.views.handle(CALLS.openFinding, async (args) => {
  await lume.services.call(GIT.plugin, GIT.reviewOpen, { session: null, path: text(args, "path") });
  await readGit();
});

// The session's name is kept by Coding agents, which tells of the change with the sessions.
lume.views.handle(CALLS.renameSession, async (args) => {
  const title = (args as Record<string, Json> | null)?.["title"];
  await lume.services.call(AGENTS.plugin, AGENTS.rename, {
    key: text(args, "key"),
    title: typeof title === "string" ? title : null,
  });
  return null;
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
