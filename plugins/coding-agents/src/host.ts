/**
 * The plugin's code. It keeps the conversations of the chat views, each with an
 * agent's program behind it; switches a pane between an agent's own terminal and its
 * chat; keeps the user's agents, profiles and defaults; and, as before, tells other
 * plugins which terminals run an agent and types text into one when they ask.
 */

import {
  agentsOf,
  BUILT_IN,
  canResume,
  cleanConfig,
  enabled,
  GRANTED,
  plain,
  resolve,
  tuiArgs,
  validProgram,
  workspaceKey,
} from "./host/agents.ts";
import { Chats } from "./host/chats.ts";
import {
  type AgentDef,
  type AgentRow,
  CALLS,
  type ChatState,
  type Config,
  ERRORS,
  EVENTS,
  type FileHit,
  type Found,
  type Prefs,
  type SendArgs,
  type SettingsSnapshot,
  type ViewKind,
  VIEWS,
} from "./shared.ts";

function fail(code: string, message: string, data?: unknown): never {
  throw new lume.LumeError(code, message, data);
}

function codeOf(error: unknown): string {
  return error instanceof lume.LumeError ? String(error.code) : "";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

// ---------------------------------------------------------------------------------
// What the user set up
// ---------------------------------------------------------------------------------

const CONFIG_KEY = "config";
let config: Config | null = null;

async function readConfig(): Promise<Config> {
  if (config === null) {
    config = cleanConfig(await lume.kv.get(CONFIG_KEY).catch(() => null));
  }
  return config;
}

async function workspace(): Promise<{ key: string; name: string; root?: string }> {
  const current = await lume.workspace.current();
  return {
    key: workspaceKey(current),
    name: current.name,
    ...(current.root ? { root: current.root } : {}),
  };
}

async function prefs(): Promise<Prefs> {
  const settings = record(await lume.settings.get().catch(() => null));
  return {
    diffLayout: settings["diff-layout"] === "split" ? "split" : "unified",
    showThinking: settings["show-thinking"] === true,
  };
}

async function fallbackView(): Promise<ViewKind> {
  const view = await lume.settings.get("default-view").catch(() => null);
  return view === "terminal" ? "terminal" : "ui";
}

/** Whether each program was found, and when that was looked at. */
const looked = new Map<string, { at: number; found: boolean | null }>();
const LOOK_AGAIN_MS = 2 * 60_000;

/** Whether a program is on this machine: null when the plugin may not run it. */
async function onMachine(program: string): Promise<boolean | null> {
  const known = looked.get(program);
  if (known && Date.now() - known.at < LOOK_AGAIN_MS) return known.found;
  let found: boolean | null;
  try {
    // Whatever it answers, it is there; one that only waits for input is stopped.
    await lume.process.run(program, ["--version"], { timeoutMs: 4_000, stdin: "", maxOutput: 4_096 });
    found = true;
  } catch (error) {
    const code = codeOf(error);
    found = code === "not_found" ? false : code === "denied" ? null : true;
  }
  looked.set(program, { at: Date.now(), found });
  return found;
}

async function foundOf(agent: AgentDef): Promise<Found> {
  const tui = await onMachine(agent.tui.program);
  let acp: boolean | null = false;
  for (const program of agent.acp ? [agent.acp.program, ...(agent.acpFallbacks ?? [])] : []) {
    acp = program === agent.tui.program ? tui : await onMachine(program);
    if (acp !== false) break;
  }
  return {
    tui: tui === true,
    acp: acp === true,
    ...(tui === null || acp === null ? { unknown: true } : {}),
  };
}

async function settingsSnapshot(): Promise<SettingsSnapshot> {
  const current = await readConfig();
  const here = await workspace();
  const agents = agentsOf(current);
  const found = await Promise.all(agents.map(foundOf));
  const rows: AgentRow[] = agents.map((agent, index) => {
    const original = BUILT_IN.find((one) => one.id === agent.id);
    const changed = original !== undefined && JSON.stringify(original) !== JSON.stringify(agent);
    const hereOn = current.workspaces[here.key]?.enabled?.[agent.id];
    return {
      agent,
      ...(changed ? { original } : {}),
      enabled: current.agents[agent.id]?.enabled !== false,
      ...(hereOn !== undefined ? { enabledHere: hereOn } : {}),
      found: found[index] as Found,
    };
  });
  const usable = (agent: AgentDef) => {
    const row = rows.find((one) => one.agent.id === agent.id);
    return row !== undefined && (row.found.acp || row.found.tui);
  };
  const resolved = resolve(current, here.key, await fallbackView(), usable);
  return {
    config: current,
    agents: rows,
    workspace: here,
    resolved: {
      ...(resolved.agent ? { agent: resolved.agent.id } : {}),
      ...(resolved.profile ? { profile: resolved.profile.id } : {}),
      view: resolved.view,
    },
  };
}

/** A folder some terminal is in, for when the workspace has no folder of its own. */
async function someFolder(): Promise<string | undefined> {
  const sessions = await lume.sessions.list().catch(() => []);
  return sessions.find((session) => !session.exited && session.cwd)?.cwd ?? undefined;
}

const chats = new Chats({
  config: readConfig,
  workspace,
  found: foundOf,
  prefs,
  folder: someFolder,
});

lume.onDeactivate(() => chats.shutdown());

// ---------------------------------------------------------------------------------
// The agents that run in terminals
// ---------------------------------------------------------------------------------

/** An agent in a terminal, as the plugins that ask are told of it. */
interface TerminalAgent {
  readonly pane: string;
  readonly program: string;
  readonly title: string;
  readonly cwd?: string;
}

/** The program in the front of each session, as the sessions last reported it. */
const front = new Map<string, string>();

/** The terminals opened to sign in to an agent, by session: the conversation that waits, and the pane. */
const signIns = new Map<string, { chat: string; pane: string }>();

/** The code a session's program ended with, where it ended with one. */
function exitCode(details: unknown): number | null {
  const code = record(details)["code"];
  return typeof code === "number" ? code : null;
}

async function programNames(): Promise<string[]> {
  const set = await lume.settings.get("programs").catch(() => null);
  const listed = (typeof set === "string" ? set : "")
    .split(",")
    .map((name) => plain(name.trim()))
    .filter((name) => name !== "");
  const own = agentsOf(await readConfig()).map((agent) => plain(agent.tui.program));
  return [...new Set([...listed, ...own])];
}

async function terminalAgents(): Promise<TerminalAgent[]> {
  const names = await programNames();
  const sessions = await lume.sessions.list();
  const found: TerminalAgent[] = [];
  for (const session of sessions) {
    if (session.exited || !session.pane) continue;
    // What runs in front, if the session said; otherwise what the terminal started.
    const running = [front.get(session.session), session.program]
      .filter((program): program is string => typeof program === "string")
      .map(plain);
    const program = running.find((name) => names.includes(name));
    if (program === undefined) continue;
    found.push({
      pane: session.pane,
      program,
      title: session.title ?? program,
      ...(session.cwd ? { cwd: session.cwd } : {}),
    });
  }
  return found;
}

/** What is known of a terminal the plugin opened for a conversation, by its pane. */
interface FromChat {
  readonly chat: string;
  readonly agent: string;
  readonly cwd: string;
  readonly session?: string;
}

const PANES_KEY = "panes";

async function paneRecords(): Promise<Record<string, FromChat>> {
  return record(await lume.kv.get(PANES_KEY).catch(() => null)) as Record<string, FromChat>;
}

async function setPaneRecord(pane: string, value: FromChat | null): Promise<void> {
  const records = { ...(await paneRecords()) };
  // Records of panes that are gone go, where the panes there are can be told.
  const sessions = await lume.sessions.list().catch(() => null);
  if (sessions !== null) {
    const open = new Set(sessions.map((one) => one.pane));
    for (const key of Object.keys(records)) if (!open.has(key) && key !== pane) delete records[key];
  }
  if (value === null) delete records[pane];
  else records[pane] = value;
  await lume.kv.set(PANES_KEY, records as unknown as never);
}

/** The panes whose header offers the chat now. */
let offered = new Set<string>();
let offering: number | null = null;

/** Shows the chat button in the header of each terminal that runs an agent. */
async function offerChat(): Promise<void> {
  const current = await readConfig();
  const defs = agentsOf(current);
  const running = await terminalAgents().catch(() => []);
  const next = new Set<string>();
  for (const agent of running) {
    const def = defs.find((one) => plain(one.tui.program) === agent.program);
    if (def?.acp) next.add(agent.pane);
  }
  for (const pane of next) {
    if (!offered.has(pane)) await lume.status.set("view", { selected: "terminal" }, pane).catch(() => {});
  }
  for (const pane of offered) {
    // A pane that became a chat keeps the switch: the chat set it for itself.
    if (!next.has(pane) && ![...chatPanes.values()].includes(pane)) {
      await lume.status.clear("view", pane).catch(() => {});
    }
  }
  offered = next;
}

function offerSoon(): void {
  if (offering !== null) return;
  offering = lume.timers.setTimeout(() => {
    offering = null;
    void offerChat();
  }, 300);
}

lume.sessions.onEvent((report) => {
  if (report.kind === "foreground") {
    const details = report.details as { name?: string } | null;
    if (typeof details?.name === "string" && details.name !== "") {
      front.set(report.session, details.name);
    } else {
      front.delete(report.session);
    }
    offerSoon();
  } else if (report.kind === "exit") {
    front.delete(report.session);
    offerSoon();
    const signedIn = signIns.get(report.session);
    if (signedIn !== undefined) {
      signIns.delete(report.session);
      const code = exitCode(report.details);
      chats.signedIn(signedIn.chat, code);
      // A terminal that did what it was opened for is in the way; one that failed says why.
      if (code === 0) lume.layout.apply({ type: "close", pane: signedIn.pane }).catch(() => {});
    }
  } else if (report.kind === "state") {
    offerSoon();
  }
});
offerSoon();

lume.services.export("list", () => terminalAgents());

/** How a send stands: the user is still reading it, or it went, or it did not. */
interface Outcome {
  state: "waiting" | "sent" | "declined" | "failed";
  message?: string;
}

/** The most text a send may hold. */
const TEXT_MAX = 64 * 1024;
/** How long one ask about a send is held open before it is answered "still waiting". */
const HOLD_MS = 20_000;

/** The sends that were asked for, by ticket, until their outcome was read. */
const sends = new Map<string, Outcome>();
let nextTicket = 1;

// A send answers at once with a ticket, and its outcome is asked for apart: the user
// is shown the text before it is typed, and may take longer to read it than a call
// between plugins may take.
lume.services.export("send", async (args) => {
  const asked = args as { pane?: unknown; text?: unknown } | null;
  const pane = asked?.pane;
  const text = asked?.text;
  if (typeof pane !== "string" || typeof text !== "string" || text.trim() === "") {
    throw new lume.LumeError("invalid", "A send names a pane and has some text.");
  }
  if (text.length > TEXT_MAX) {
    throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
  }
  // Only into a terminal that runs an agent now: never into a shell, which would run it.
  const agent = (await terminalAgents()).find((one) => one.pane === pane);
  if (!agent) {
    throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
  }
  const ticket = `s${Date.now().toString(36)}${nextTicket++}`;
  const outcome: Outcome = { state: "waiting" };
  sends.set(ticket, outcome);
  // Pasted as one piece, so its line breaks do not send it early, and then sent: one
  // thing typed, so the user is asked once.
  const typed = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~\r`;
  lume.panes.write(pane, typed).then(
    () => {
      outcome.state = "sent";
    },
    (error: unknown) => {
      const denied = error instanceof lume.LumeError && error.code === "denied";
      outcome.state = denied ? "declined" : "failed";
      outcome.message = messageOf(error);
    },
  );
  return { ticket, pane, program: agent.program };
});

lume.services.export("outcome", async (args) => {
  const ticket = (args as { ticket?: unknown } | null)?.ticket;
  const outcome = typeof ticket === "string" ? sends.get(ticket) : undefined;
  if (typeof ticket !== "string" || !outcome) {
    throw new lume.LumeError("not_found", "There is no such send.");
  }
  const until = Date.now() + HOLD_MS;
  while (outcome.state === "waiting" && Date.now() < until) {
    await new Promise<void>((resolve) => lume.timers.setTimeout(() => resolve(), 250));
  }
  if (outcome.state !== "waiting") sends.delete(ticket);
  return { ...outcome };
});

// ---------------------------------------------------------------------------------
// Opening an agent, and switching between its two forms
// ---------------------------------------------------------------------------------

async function folderForNew(): Promise<string> {
  const here = await workspace();
  const folder = here.root ?? (await someFolder());
  if (!folder) {
    fail(ERRORS.noFolder, "There is no folder to work in: set the workspace's folder, or open a terminal in the project first.");
  }
  return folder;
}

/** Opens a terminal that runs an agent's own program, beside a pane or in a tab. */
async function openTerminal(agent: AgentDef, cwd: string, session: string | undefined, beside?: string): Promise<string> {
  try {
    const opened = await lume.sessions.spawn(undefined, {
      program: agent.tui.program,
      args: tuiArgs(agent, session),
      cwd,
      ...(agent.env && Object.keys(agent.env).length > 0 ? { env: { ...agent.env } } : {}),
      place: beside === undefined ? "tab" : "right",
      ...(beside === undefined ? {} : { pane: beside }),
    });
    return opened.pane;
  } catch (error) {
    const code = codeOf(error);
    if (code === "not_found") {
      fail(ERRORS.notInstalled, `\`${agent.tui.program}\` was not found on this machine.`);
    }
    if (code === "denied") {
      fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${agent.tui.program}\` for this plugin. Allow it in the plugin's settings view.`);
    }
    throw error;
  }
}

async function openChat(state: ChatState, title: string): Promise<void> {
  await lume.ui.openView(VIEWS.chat, { state: state as unknown as never, place: "tab", title });
}

async function newSession(agentId?: string, profileId?: string, view?: ViewKind): Promise<void> {
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
  const picked = resolve(current, here.key, await fallbackView());
  const profile = profileId !== undefined ? (current.profiles.find((one) => one.id === profileId) ?? null) : agentId === undefined ? picked.profile : null;
  const wanted = profile?.agent ?? agentId ?? picked.agent?.id;
  let agent = defs.find((one) => one.id === wanted) ?? null;
  if (agent === null && agentId === undefined && profileId === undefined) {
    // No default was chosen: the first agent that is on the machine.
    for (const def of defs) {
      const found = await foundOf(def);
      if (found.acp || found.tui) {
        agent = def;
        break;
      }
    }
  }
  const shown = view ?? profile?.view ?? picked.view;
  if (agent === null) {
    // Nothing to start with: the chat view says so, and offers the choice.
    await openChat({}, "Agent");
    return;
  }
  if (shown === "terminal") {
    const cwd = await folderForNew();
    await openTerminal(agent, cwd, undefined);
    return;
  }
  await openChat({ agent: agent.id, ...(profile ? { profile: profile.id } : {}) }, agent.label);
}

/** The pane a chat view was put in for a terminal, in the terminal's place. */
async function swapIn(old: string, made: string): Promise<void> {
  await lume.layout.apply({ type: "swap", a: old, b: made });
  await lume.layout.apply({ type: "close", pane: old });
  await lume.layout.apply({ type: "focus", target: { type: "pane", pane: made } }).catch(() => {});
}

/** A terminal that runs an agent becomes that agent's chat, where the terminal was. */
async function toUi(pane: string): Promise<void> {
  const current = await readConfig();
  const records = await paneRecords();
  const known = records[pane];
  const running = (await terminalAgents()).find((one) => one.pane === pane);
  const defs = agentsOf(current);
  const agent = defs.find((one) => one.id === known?.agent) ?? defs.find((one) => running && plain(one.tui.program) === running.program);
  if (!agent) fail(ERRORS.notRunning, "No coding agent that the plugin knows is running in that pane.");
  if (!agent.acp) {
    fail(ERRORS.notInstalled, `${agent.label} has no program set that the chat can talk to. Set one in the plugin's settings view.`);
  }
  const cwd = running?.cwd ?? known?.cwd ?? (await folderForNew());
  const ok = await lume.ui.confirm(
    `Show ${agent.label} as a chat?`,
    known?.session || canResume(agent)
      ? "The agent's program in this terminal is ended, and the chat goes on with its conversation where the agent can hand it over."
      : "The agent's program in this terminal is ended. This agent cannot hand its conversation over, so the chat starts a new one.",
    { confirm: "Show as chat" },
  );
  if (!ok) return;
  const state: ChatState = {
    ...(known ? { chat: known.chat } : {}),
    agent: agent.id,
    cwd,
    ...(known?.session ? { session: known.session } : {}),
    fromTerminal: true,
  };
  const applied = record(
    await lume.layout.apply({
      type: "split",
      pane,
      dir: "right",
      ratio: 500_000,
      content: { type: "plugin_view", plugin: lume.self.id, view: VIEWS.chat, state: state as unknown as never },
    }),
  );
  const made = record(applied["created"])["pane"];
  if (typeof made !== "string") fail("failed", "The chat's pane was not made.");
  await swapIn(pane, made);
  await lume.layout.apply({ type: "pane_rename", pane: made, title: agent.label }).catch(() => {});
  await setPaneRecord(pane, null);
  offerSoon();
}

/** A chat becomes the agent's own terminal, where the chat was. */
async function toTerminal(instance: string, pane: string | undefined): Promise<void> {
  if (pane === undefined) fail("invalid", "Only a chat in a pane can become a terminal.");
  const released = await chats.release(instance);
  let made: string;
  try {
    made = await openTerminal(released.agent, released.cwd, released.session, pane);
  } catch (error) {
    // The terminal did not open: the chat goes on as it was.
    await chats.restart(instance, false).catch(() => {});
    throw error;
  }
  await setPaneRecord(made, {
    chat: released.chat,
    agent: released.agent.id,
    cwd: released.cwd,
    ...(released.session ? { session: released.session } : {}),
  });
  await swapIn(pane, made);
  offerSoon();
}

function paneArg(args: unknown): string | undefined {
  const pane = record(args)["pane"];
  return typeof pane === "string" ? pane : undefined;
}

/** The terminal that runs an agent, where there is just one: the one that is meant. */
async function onlyAgentTerminal(): Promise<string | undefined> {
  const running = await terminalAgents();
  return running.length === 1 ? running[0]?.pane : undefined;
}

lume.commands.register("new-chat", async () => {
  await newSession();
  return null;
});

lume.commands.register("new-chat-with", async () => {
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
  const items = [
    ...current.profiles
      .filter((profile) => defs.some((agent) => agent.id === profile.agent))
      .map((profile) => ({
        id: `profile:${profile.id}`,
        label: profile.name,
        detail: `Profile · ${defs.find((agent) => agent.id === profile.agent)?.label ?? profile.agent}${profile.notes ? ` · ${profile.notes}` : ""}`.slice(0, 200),
      })),
    ...defs.flatMap((agent) => [
      { id: `ui:${agent.id}`, label: agent.label, detail: "As a chat" },
      { id: `terminal:${agent.id}`, label: `${agent.label} in a terminal`, detail: `Runs ${agent.tui.program}` },
    ]),
  ];
  const chosen = await lume.ui.pick(items, { title: "New agent session", placeholder: "An agent or a profile" });
  if (chosen === null) return null;
  const [kind, id] = [chosen.slice(0, chosen.indexOf(":")), chosen.slice(chosen.indexOf(":") + 1)];
  if (kind === "profile") await newSession(undefined, id);
  else await newSession(id, undefined, kind === "terminal" ? "terminal" : "ui");
  return null;
});

lume.commands.register("to-ui", async (args) => {
  const pane = paneArg(args) ?? (await onlyAgentTerminal());
  if (pane === undefined) {
    fail(ERRORS.notRunning, "Use the Chat button in the header of the agent's terminal: the plugin cannot tell which terminal is meant.");
  }
  await toUi(pane);
  return null;
});

lume.commands.register("to-terminal", async (args) => {
  const pane = paneArg(args);
  const views = await lume.views.instances(VIEWS.chat);
  const view = pane !== undefined ? views.find((one) => one.pane === pane) : views.length === 1 ? views[0] : undefined;
  if (!view) fail(ERRORS.noSession, "There is no agent's chat in that pane. Use Terminal in the header of the chat's pane.");
  await toTerminal(view.instance, view.pane ?? undefined);
  return null;
});

// The switch in a pane's header: the part that was pressed is the form that is wanted.
lume.commands.register("show-as", async (args) => {
  const pane = paneArg(args);
  const wanted = record(args)["value"];
  if (pane === undefined || (wanted !== "ui" && wanted !== "terminal")) {
    fail("invalid", "The switch names a pane and one of its two forms.");
  }
  const view = (await lume.views.instances(VIEWS.chat)).find((one) => one.pane === pane);
  if (wanted === "terminal") {
    if (view) await toTerminal(view.instance, pane);
  } else if (!view) {
    await toUi(pane);
  }
  return null;
});

lume.commands.register("toggle", async (args) => {
  const pane = paneArg(args);
  const views = await lume.views.instances(VIEWS.chat);
  const view = pane !== undefined ? views.find((one) => one.pane === pane) : undefined;
  if (view) {
    await toTerminal(view.instance, view.pane ?? undefined);
    return null;
  }
  const terminal = pane ?? (views.length === 0 ? await onlyAgentTerminal() : undefined);
  const running = terminal === undefined ? undefined : (await terminalAgents()).find((one) => one.pane === terminal);
  if (terminal !== undefined && running) {
    await toUi(terminal);
    return null;
  }
  if (views.length === 1 && views[0]) {
    await toTerminal(views[0].instance, views[0].pane ?? undefined);
    return null;
  }
  fail(ERRORS.notRunning, "Use the switch in the header of the agent's pane: the plugin cannot tell which agent is meant.");
});

lume.commands.register("settings", async () => {
  await lume.ui.openView(VIEWS.settings, { place: "tab", reuse: true, title: "Agents" });
  return null;
});

// ---------------------------------------------------------------------------------
// What the views ask for
// ---------------------------------------------------------------------------------

/** The chat panes whose header holds the switch to the terminal and the settings. */
const chatPanes = new Map<string, string>();

/** Puts a chat's controls in the header of its pane, beside the pane's own buttons. */
function headerFor(instance: string, pane: string | undefined): void {
  if (pane === undefined) return;
  chatPanes.set(instance, pane);
  lume.status.set("view", { selected: "ui" }, pane).catch(() => {});
  lume.status.set("agent-settings", { tooltip: "Agents, profiles and defaults" }, pane).catch(() => {});
}

lume.views.onClose((view) => {
  if (view.view !== VIEWS.chat) return;
  chats.closed(view.instance);
  const pane = chatPanes.get(view.instance) ?? view.pane;
  chatPanes.delete(view.instance);
  if (pane !== undefined) {
    if (!offered.has(pane)) lume.status.clear("view", pane).catch(() => {});
    lume.status.clear("agent-settings", pane).catch(() => {});
  }
});

lume.views.handle(CALLS.open, (args, from) => {
  headerFor(from.instance, from.pane);
  return chats.open(record(args) as ChatState, from.instance);
});

/** The chat in a pane, for a command run from that pane's header or menu. */
async function chatIn(args: unknown): Promise<string> {
  const pane = paneArg(args);
  const views = await lume.views.instances(VIEWS.chat);
  const view = pane !== undefined ? views.find((one) => one.pane === pane) : views.length === 1 ? views[0] : undefined;
  if (!view) fail(ERRORS.noSession, "There is no agent's chat in that pane.");
  return view.instance;
}

lume.commands.register("new-conversation", async (args) => {
  await chats.restart(await chatIn(args), true);
  return null;
});

lume.commands.register("restart-agent", async (args) => {
  await chats.restart(await chatIn(args), false);
  return null;
});

lume.views.handle(CALLS.send, async (args, from) => {
  await chats.send(from.instance, record(args) as unknown as SendArgs);
  return null;
});

lume.views.handle(CALLS.cancel, (_args, from) => {
  chats.cancel(from.instance);
  return null;
});

lume.views.handle(CALLS.permit, (args, from) => {
  const { block, option } = record(args);
  if (typeof block !== "string" || typeof option !== "string") fail("invalid", "An answer names its question and an option.");
  chats.permit(from.instance, block, option);
  return null;
});

for (const [call, what] of [
  [CALLS.setMode, "mode"],
  [CALLS.setModel, "model"],
  [CALLS.setEffort, "effort"],
] as const) {
  lume.views.handle(call, async (args, from) => {
    const value = record(args)["value"];
    if (typeof value !== "string") fail("invalid", "A choice has a value.");
    await chats.set(from.instance, what, value);
    return null;
  });
}

lume.views.handle(CALLS.setOption, async (args, from) => {
  const { id, value } = record(args);
  if (typeof id !== "string" || (typeof value !== "string" && typeof value !== "boolean")) {
    fail("invalid", "An option is named, and set to a value or to on or off.");
  }
  await chats.setOption(from.instance, id, value);
  return null;
});

// Signing in: the agent does it itself, or its program is run in a terminal beside the
// chat with what the agent's way of signing in adds, and the chat starts again once
// that program ends well.
lume.views.handle(CALLS.signIn, async (args, from) => {
  const method = record(args)["method"];
  if (typeof method !== "string") fail("invalid", "A way of signing in is named.");
  const terminal = await chats.signIn(from.instance, method);
  if (terminal === null) return null;
  let opened: Awaited<ReturnType<typeof lume.sessions.spawn>>;
  try {
    opened = await lume.sessions.spawn(undefined, {
      program: terminal.program,
      args: terminal.args,
      cwd: terminal.cwd,
      ...(Object.keys(terminal.env).length > 0 ? { env: terminal.env } : {}),
      place: from.pane === undefined ? "tab" : "down",
      ...(from.pane === undefined ? {} : { pane: from.pane }),
    });
  } catch (error) {
    const code = codeOf(error);
    if (code === "not_found") fail(ERRORS.notInstalled, `\`${terminal.program}\` was not found on this machine.`);
    if (code === "denied") {
      fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${terminal.program}\` for this plugin. Allow it in the plugin's settings view.`);
    }
    throw error;
  }
  lume.layout.apply({ type: "pane_rename", pane: opened.pane, title: terminal.title }).catch(() => {});
  // Without the session's name its end cannot be told: the user starts the chat again.
  if (opened.session !== undefined) signIns.set(opened.session, { chat: terminal.chat, pane: opened.pane });
  return null;
});

lume.views.handle(CALLS.choose, async (args, from) => {
  const { agent, profile } = record(args);
  await chats.choose(from.instance, typeof agent === "string" ? agent : undefined, typeof profile === "string" ? profile : undefined);
  return null;
});

lume.views.handle(CALLS.restart, async (args, from) => {
  await chats.restart(from.instance, record(args)["fresh"] === true);
  return null;
});

lume.views.handle(CALLS.toTerminal, async (_args, from) => {
  await toTerminal(from.instance, from.pane);
  return null;
});

lume.views.handle(CALLS.copy, async (args) => {
  const text = record(args)["text"];
  if (typeof text !== "string") fail("invalid", "There is nothing to copy.");
  await lume.clipboard.write(text);
  return null;
});

lume.views.handle(CALLS.openPath, async (args, from) => {
  const path = record(args)["path"];
  if (typeof path !== "string" || path === "") fail("invalid", "There is no path to open.");
  const absolute = /^([A-Za-z]:[\\/]|\/)/.test(path);
  const base = absolute ? "" : (chats.of(from.instance).cwd ?? "");
  const full = absolute ? path : `${base.replace(/[\\/]+$/, "")}/${path}`;
  await lume.commands.execute("lume.app.open", { path: full });
  return null;
});

lume.views.handle(CALLS.openSettings, async () => {
  await lume.ui.openView(VIEWS.settings, { place: "tab", reuse: true, title: "Agents" });
  return null;
});

/** The workspace's files by name, read once in a while, for mentioning one. */
let files: { at: number; root: string; list: FileHit[] } | null = null;
const FILES_MAX = 6_000;
const FILES_AGE_MS = 30_000;
const SKIPPED = new Set([".git", "node_modules", "target", "dist", "build", ".venv", "__pycache__", ".next", "vendor"]);

async function workspaceFiles(root: string): Promise<FileHit[]> {
  if (files && files.root === root && Date.now() - files.at < FILES_AGE_MS) return files.list;
  const list: FileHit[] = [];
  const queue: string[] = [""];
  while (queue.length > 0 && list.length < FILES_MAX) {
    const folder = queue.shift() as string;
    let entries: Awaited<ReturnType<typeof lume.fs.list>>;
    try {
      entries = await lume.fs.list(folder === "" ? "${workspace}" : `\${workspace}/${folder}`);
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (SKIPPED.has(entry.name) || entry.name.startsWith(".")) continue;
      const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
      if (entry.kind === "dir") {
        list.push({ path: `${path}/`, dir: true });
        queue.push(path);
      } else if (entry.kind === "file") {
        list.push({ path, dir: false });
      }
      if (list.length >= FILES_MAX) break;
    }
  }
  files = { at: Date.now(), root, list };
  return list;
}

lume.views.handle(CALLS.files, async (args) => {
  const query = String(record(args)["query"] ?? "").toLowerCase();
  const here = await workspace();
  if (!here.root) return [];
  const all = await workspaceFiles(here.root);
  const hits: FileHit[] = [];
  // Names that begin with what was typed come before those that only hold it.
  for (const pass of [0, 1]) {
    for (const file of all) {
      if (hits.length >= 30) break;
      const name = file.path.replace(/\/$/, "").split("/").pop() ?? "";
      const at = name.toLowerCase().indexOf(query);
      const inPath = file.path.toLowerCase().includes(query);
      if (pass === 0 ? at === 0 : at !== 0 && inPath) hits.push(file);
    }
  }
  return hits;
});

lume.views.handle(CALLS.settingsGet, async (args) => {
  if (record(args)["look"] === true) looked.clear();
  return settingsSnapshot();
});

async function settingsChanged(): Promise<void> {
  const snapshot = await settingsSnapshot();
  await lume.views.post(VIEWS.settings, EVENTS.settings, snapshot as unknown as never).catch(() => {});
  await chats.choicesChanged();
  offerSoon();
}

lume.views.handle(CALLS.settingsSet, async (args) => {
  const next = cleanConfig(record(args)["config"]);
  config = next;
  await lume.kv.set(CONFIG_KEY, next as unknown as never);
  await settingsChanged();
  return null;
});

/** Asks the user to let the plugin run a program an agent of theirs needs. */
lume.views.handle(CALLS.allow, async (args) => {
  const program = record(args)["program"];
  if (typeof program !== "string" || !validProgram(program)) {
    fail("invalid", "A program is named by its name alone, as `claude`: letters, digits and . _ + -.");
  }
  if (GRANTED.some((name) => plain(name) === plain(program))) return true;
  const granted = await lume.permissions.request("process.run", [program], `to run ${program} as a coding agent you added`);
  looked.delete(program);
  if (granted) await settingsChanged();
  return granted;
});

lume.settings.onChange(() => {
  void chats.choicesChanged();
  offerSoon();
});

lume.workspace.onChange(() => {
  files = null;
  void settingsChanged();
});
