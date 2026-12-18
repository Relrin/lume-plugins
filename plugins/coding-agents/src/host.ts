/**
 * The plugin's code. It keeps the conversations of the chat views, each with an
 * agent's program behind it; switches a pane between an agent's own terminal and its
 * chat; keeps the user's agents, profiles and defaults; and, as before, tells other
 * plugins which terminals run an agent and types text into one when they ask.
 */

import {
  agentsOf,
  agentState,
  BUILT_IN,
  canResume,
  cleanConfig,
  defaultsFor,
  enabled,
  type FromFile,
  GRANTED,
  plain,
  resolve,
  validProgram,
  withFile,
  withoutFile,
  workspaceKey,
} from "./host/agents.ts";
import { catalogueOf, pictureOf, PROVIDERS } from "./host/catalogue.ts";
import { Chats, type Offer } from "./host/chats.ts";
import { sessionOfProcess } from "./host/claude-registry.ts";
import { type TerminalHold, twiceOpen } from "./host/holders.ts";
import { markOf } from "./host/marks.ts";
import { folderOf, type ListRow, listLines, runVerb } from "./host/cli.ts";
import { freshSession, OFFER_MODELS_MAX, type Offers, onWindows, profileLists, skippedNote, terminalLaunch } from "./host/launch.ts";
import { type RunArgs, Runs } from "./host/runs.ts";
import {
  chatState,
  LastWork,
  type ProgramStatus,
  type SessionState,
  Since,
  type SubSession,
  subsOf,
  terminalState,
  TitleWork,
  titleWork,
  touchedOf,
} from "./host/status.ts";
import {
  askedElsewhere,
  cannotRunThere,
  choicesOf,
  type Elsewhere,
  elsewhereOf,
  jobsOf,
  namedWith,
  pickStart,
  programOfLine,
  runsIn,
  shownText,
  startsOf,
  type Targets,
  type TargetSession,
} from "./host/services.ts";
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
  type OpenHow,
  type Prefs,
  type Profile,
  type SendArgs,
  type SessionScope,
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
/** What the user set up in the plugin's own view, as it is kept. */
let stored: Config | null = null;
/** That, with the profiles and jobs of the configuration file laid over it. */
let merged: FromFile | null = null;

async function storedConfig(): Promise<Config> {
  if (stored === null) stored = cleanConfig(await lume.kv.get(CONFIG_KEY).catch(() => null));
  return stored;
}

async function fromFile(): Promise<FromFile> {
  if (merged === null) {
    const kept = await storedConfig();
    const settings = record(await lume.settings.get().catch(() => null));
    merged = withFile(kept, settings["profiles"], settings["jobs"]);
  }
  return merged;
}

async function readConfig(): Promise<Config> {
  return (await fromFile()).config;
}

/**
 * The workspace in use. One whose terminals start in a distribution of WSL has its folder
 * there: `machine` names the distribution, and its agents run there too.
 */
async function workspace(): Promise<{ key: string; name: string; root?: string; machine?: string }> {
  const current = await lume.workspace.current();
  const host = current.root
    ? (await lume.workspace.list().catch(() => [])).find((one) => one.current)?.host
    : undefined;
  return {
    key: workspaceKey(current),
    name: current.name,
    ...(current.root ? { root: current.root } : {}),
    ...(host?.startsWith("wsl:") ? { machine: host } : {}),
  };
}

/** Kept once the warning about a mode that asks nothing was put away. */
const AUTO_WARNED_KEY = "auto-warned";

async function prefs(): Promise<Prefs> {
  const settings = record(await lume.settings.get().catch(() => null));
  return {
    diffLayout: settings["diff-layout"] === "split" ? "split" : "unified",
    autoWarned: (await lume.kv.get(AUTO_WARNED_KEY).catch(() => null)) === true,
  };
}

async function fallbackView(): Promise<ViewKind> {
  const view = await lume.settings.get("default-view").catch(() => null);
  return view === "terminal" ? "terminal" : "ui";
}

/**
 * Whether each program was found, what it said its version is, and when that was looked
 * at, by the machine it was looked for on (nothing for this one) and its name.
 */
const looked = new Map<string, { at: number; found: boolean | null; version?: string }>();
const LOOK_AGAIN_MS = 2 * 60_000;

/** The first line a program answered `--version` with, where it is short enough to be one. */
function versionOf(said: string): string | undefined {
  const line = said.trim().split(/\r?\n/)[0]?.trim() ?? "";
  return line !== "" && line.length <= 60 ? line : undefined;
}

/**
 * Whether a program is on this machine, or on another one it may be run on (a
 * distribution of WSL): null when the plugin may not run it there, or that machine
 * cannot be reached now. Nothing asks the user here: a machine they have not let the
 * plugin run programs on stays unknown until they do.
 */
async function onMachine(program: string, machine?: string): Promise<{ found: boolean | null; version?: string }> {
  const key = `${machine ?? ""}|${program}`;
  const known = looked.get(key);
  if (known && Date.now() - known.at < LOOK_AGAIN_MS) return known;
  let found: boolean | null;
  let version: string | undefined;
  try {
    // Whatever it answers, it is there; one that only waits for input is stopped.
    const answered = await lume.process.run(program, ["--version"], {
      timeoutMs: machine === undefined ? 4_000 : 10_000,
      stdin: "",
      maxOutput: 4_096,
      ...(machine === undefined ? {} : { machine }),
    });
    found = true;
    version = versionOf(String(record(answered)["stdout"] ?? ""));
  } catch (error) {
    const code = codeOf(error);
    found = MISSING.has(code) ? false : UNKNOWN.has(code) ? null : true;
  }
  const seen = { at: Date.now(), found, ...(version !== undefined ? { version } : {}) };
  looked.set(key, seen);
  return seen;
}

/** The failures that say a program is not there. */
const MISSING = new Set(["not_found", "program_missing"]);
/** The failures that leave it unknown: the plugin may not run it, or the machine cannot be asked now. */
const UNKNOWN = new Set(["denied", "machine_not_allowed", "not_connected", "sign_in", "cannot_run", "unavailable"]);

/** Forgets what was found on a machine, once the user let the plugin run programs there. */
function lookAgainOn(machine: string): void {
  for (const key of [...looked.keys()]) if (key.startsWith(`${machine}|`)) looked.delete(key);
}

async function foundOf(agent: AgentDef, machine?: string): Promise<Found> {
  const tui = await onMachine(agent.tui.program, machine);
  let acp: boolean | null = false;
  for (const program of agent.acp ? [agent.acp.program, ...(agent.acpFallbacks ?? [])] : []) {
    acp = program === agent.tui.program ? tui.found : (await onMachine(program, machine)).found;
    if (acp !== false) break;
  }
  return {
    tui: tui.found === true,
    acp: acp === true,
    ...(tui.found === null || acp === null ? { unknown: true } : {}),
    ...(tui.version !== undefined ? { version: tui.version } : {}),
  };
}

const OFFERS_KEY = "offers";
let offers: Record<string, Offers[string]> | null = null;

async function readOffers(): Promise<Record<string, Offers[string]>> {
  if (offers === null) offers = record(await lume.kv.get(OFFERS_KEY).catch(() => null)) as Record<string, Offers[string]>;
  return offers;
}

/** A running agent said what it offers: kept, for choosing a profile's settings from. */
async function keepOffer(agent: string, provider: string, offer: Offer): Promise<void> {
  const all = await readOffers();
  const key = `${agent}|${provider}`;
  const next = {
    models: offer.models.slice(0, OFFER_MODELS_MAX),
    modes: [...offer.modes],
    efforts: [...offer.efforts],
  };
  const before = all[key];
  if (before && JSON.stringify({ ...before, at: 0 }) === JSON.stringify({ at: 0, ...next })) return;
  all[key] = { at: Date.now(), ...next };
  await lume.kv.set(OFFERS_KEY, all as unknown as never);
  await postSettings();
}

async function settingsSnapshot(): Promise<SettingsSnapshot> {
  const file = await fromFile();
  const current = file.config;
  const here = await workspace();
  const agents = agentsOf(current);
  const found = await Promise.all(agents.map((agent) => foundOf(agent)));
  // Agents are looked for in the distributions the user let the plugin run them in.
  const distros = (await lume.machines.list().catch(() => []))
    .filter((one) => one.kind === "wsl")
    .map((one) => ({ machine: one.machine, label: one.label, allowed: one.allowed }));
  const places = await Promise.all(
    agents.map(async (agent) => {
      const there: string[] = [];
      for (const distro of distros) {
        if (distro.allowed && (await onMachine(agent.tui.program, distro.machine)).found === true) there.push(distro.label);
      }
      return there;
    }),
  );
  const rows: AgentRow[] = agents.map((agent, index) => {
    const original = BUILT_IN.find((one) => one.id === agent.id);
    const changed = original !== undefined && JSON.stringify(original) !== JSON.stringify(agent);
    const hereOn = current.workspaces[here.key]?.enabled?.[agent.id];
    const known = catalogueOf(agent.id);
    const state = agentState(found[index] as Found);
    return {
      agent,
      ...(changed ? { original } : {}),
      enabled: current.agents[agent.id]?.enabled !== false,
      ...(hereOn !== undefined ? { enabledHere: hereOn } : {}),
      found: found[index] as Found,
      state,
      ...(state === "limited" && agent.acp
        ? { needs: { bin: agent.acp.program, ...(agent.install ? { install: agent.install } : {}) } }
        : {}),
      ...(known?.installTui ? { installTui: known.installTui } : {}),
      providers: known?.providers ?? [],
      ...((places[index] ?? []).length > 0 ? { places: places[index] } : {}),
    };
  });
  const usable = (agent: AgentDef) => {
    const row = rows.find((one) => one.agent.id === agent.id);
    return row !== undefined && (row.found.acp || row.found.tui);
  };
  const fallback = await fallbackView();
  const resolved = resolve(current, here.key, fallback, "sessions", usable);
  return {
    config: current,
    agents: rows,
    workspace: here,
    resolved: {
      ...(resolved.agent ? { agent: resolved.agent.id } : {}),
      ...(resolved.profile ? { profile: resolved.profile.id } : {}),
      view: resolved.view,
    },
    fallbackView: fallback,
    providers: PROVIDERS,
    lists: profileLists(agents, await readOffers()),
    fileJobs: file.jobs,
    problems: file.problems,
    ...(distros.length > 0 ? { distros } : {}),
  };
}

/** A folder some terminal is in, for when the workspace has no folder of its own. */
async function someFolder(): Promise<string | undefined> {
  const sessions = await lume.sessions.list().catch(() => []);
  const cwd = sessions.find((session) => !session.exited && session.cwd)?.cwd;
  return cwd ? folderOf(cwd) : undefined;
}

const RECENT_KEY = "recent-models";
/** The most models that are kept as last picked, for each agent. */
const RECENT_MAX = 4;
/** The models that were last picked for each agent, newest first. */
const recentModels = new Map<string, string[]>();

void lume.kv
  .get(RECENT_KEY)
  .then((kept) => {
    for (const [agent, models] of Object.entries(record(kept))) {
      if (!Array.isArray(models) || recentModels.has(agent)) continue;
      recentModels.set(agent, models.filter((one): one is string => typeof one === "string").slice(0, RECENT_MAX));
    }
  })
  .catch(() => {});

const chats = new Chats({
  config: readConfig,
  workspace,
  found: foundOf,
  allowOn,
  prefs,
  folder: someFolder,
  offered: (agent, provider, offer) => {
    void keepOffer(agent, provider, offer).catch(() => {});
  },
  recent: {
    of: (agent) => recentModels.get(agent) ?? [],
    picked: (agent, model) => {
      const before = recentModels.get(agent) ?? [];
      if (before[0] === model) return;
      recentModels.set(agent, [model, ...before.filter((one) => one !== model)].slice(0, RECENT_MAX));
      lume.kv.set(RECENT_KEY, Object.fromEntries(recentModels) as unknown as never).catch(() => {});
    },
  },
  changed: () => sessionsChanged(),
  terminals: (agent) => terminalHolds(agent),
  // What the agent can do is known now: the header shows what goes with it.
  opened: () => offerSoon(),
});

/** The runs that have no pane: a profile, one message, and the text of the answer. */
const runs = new Runs({ config: readConfig, workspace, found: foundOf, folder: someFolder });

lume.onDeactivate(() => {
  chats.shutdown();
  runs.shutdown();
});

// ---------------------------------------------------------------------------------
// The agents that run in terminals
// ---------------------------------------------------------------------------------

/** An agent in a terminal, as the plugins that ask are told of it. */
interface TerminalAgent {
  readonly pane: string;
  readonly program: string;
  readonly title: string;
  readonly cwd?: string;
  /** Where it is, if that is another machine: there its folder is a path of that machine's. */
  readonly place?: Elsewhere;
  /** Which of the agents the plugin knows it is, where it is one. */
  readonly agent?: string;
  /** The terminal's session. */
  readonly session: string;
  /** How its program last said its work stands, where it says. */
  readonly status?: ProgramStatus;
}

/** The program in the front of each session, as the sessions last reported it. */
const front = new Map<string, string>();

/**
 * The program of the command line each session's shell runs now, as it said. In WSL the
 * program in front is `wsl.exe` whatever runs inside: what the shell there said it runs
 * is how an agent there is known.
 */
const lines = new Map<string, string>();

/**
 * The process of Claude Code in front of each session that runs one here, by session:
 * the file it keeps of itself says which of its sessions it is on.
 */
const livePids = new Map<string, number>();

/** The agent's session each terminal is on, as the agent itself last said, by the terminal's session. */
const onSession = new Map<string, string>();

/** When each terminal came to the agent's session it is on, by pane: the later of two on one session is the second. */
const cameAt = new Map<string, number>();

/**
 * When the program in front of each terminal started, by the terminal's session, as far
 * as was seen while the plugin ran: what its shell said it started, or what came to the
 * front. `resumes` says the command line asked to go on with an earlier conversation.
 * A session that was there before the plugin started is not known here.
 */
const startedAt = new Map<string, { at: number; resumes: boolean; line: boolean }>();

/** When each session was first heard of while it ran, by session; 0 for one that was there before the plugin. */
const heardAt = new Map<string, number>();

/** The arguments of a command line that go on with an earlier conversation. */
const RESUMING = /(^|\s)(-c|--continue|-r|--resume|--session|--session-id)(\s|=|$)/;

/** The programs whose process may be Claude Code's own: its program, or what runs it as a script. */
const CLAUDE_HOSTS = new Set(["claude", "node", "bun"]);
/** How often the sessions of the programs of Claude Code that run are looked at again. */
const LIVE_MS = 3_000;
let liveTimer: number | null = null;

/** Takes the process in front of a session from a report, where it may be Claude Code's. */
function notePid(session: string, kind: string, details: unknown): void {
  const told = record(details);
  const ahead = kind === "state" ? record(record(told["state"])["foreground"]) : told;
  const pid = ahead["pid"];
  const name = ahead["name"];
  if (typeof pid !== "number" || typeof name !== "string" || !CLAUDE_HOSTS.has(plain(name))) return;
  if (livePids.get(session) === pid) return;
  void readLive(session, pid);
}

/** Reads which session the program of Claude Code with that process is on, for a terminal's session. */
async function readLive(session: string, pid: number): Promise<void> {
  const id = await sessionOfProcess(pid);
  if (id === undefined) {
    // Another process, or one of it that ended: the one known before, if any, is kept.
    if (livePids.get(session) === pid) {
      livePids.delete(session);
      if (onSession.delete(session)) sessionsChanged();
    }
    return;
  }
  livePids.set(session, pid);
  if (liveTimer === null) watchLive();
  if (onSession.get(session) === id) return;
  onSession.set(session, id);
  await liveMoved(session, id);
}

/** Looks at the sessions of the programs of Claude Code that run again in a while, while there are any. */
function watchLive(): void {
  liveTimer = lume.timers.setTimeout(() => {
    liveTimer = null;
    void Promise.all([...livePids].map(([session, pid]) => readLive(session, pid))).finally(() => {
      if (livePids.size > 0 && liveTimer === null) watchLive();
    });
  }, LIVE_MS);
}

/** A terminal's agent went to another of its sessions: its pane is known to have it now. */
async function liveMoved(session: string, id: string): Promise<void> {
  const entry = (await lume.sessions.list().catch(() => [])).find((one) => one.session === session);
  const pane = entry?.pane;
  if (pane === undefined) return;
  cameAt.set(pane, Date.now());
  const known = (await paneRecords()).get(pane);
  if (known?.form === "terminal" && known.session !== id) await setRecord(pane, { ...known, session: id });
  sessionsChanged();
  await checkTwice();
}

/**
 * The terminals that run an agent on a session that is known: by what the plugin opened
 * them with, or by what the agent itself said since.
 */
async function terminalHolds(agent?: string): Promise<TerminalHold[]> {
  const all = await paneRecords();
  const defs = agentsOf(await readConfig());
  const holds: TerminalHold[] = [];
  for (const one of await terminalAgents().catch(() => [])) {
    if (one.agent === undefined || (agent !== undefined && one.agent !== agent)) continue;
    const known = all.get(one.pane);
    const session = onSession.get(one.session) ?? (known?.form === "terminal" ? known.session : undefined);
    if (session === undefined) continue;
    // Named as its tab is: a terminal opened here is called after its agent, and one the
    // user started the agent in by what its program calls it.
    const label = known?.form === "terminal" ? defs.find((def) => def.id === known.agent)?.label : undefined;
    holds.push({
      pane: one.pane,
      agent: one.agent,
      session,
      title: label ?? one.title,
      ...(one.status?.state === "working" ? { busy: true } : {}),
      ...(one.status?.state === "blocked" ? { waiting: true } : {}),
    });
  }
  return holds;
}

/** The second copies the user was asked about, by pane and session: each is asked about once. */
const warned = new Set<string>();

/**
 * A terminal went to a session that another pane has: two programs that write the one
 * session write over each other, so the user is asked whether to go to the other pane.
 */
async function checkTwice(): Promise<void> {
  const twice = twiceOpen(await chats.holds(), await terminalHolds(), (pane) => cameAt.get(pane) ?? 0);
  for (const one of twice) {
    const key = `${one.pane}\n${one.session}`;
    if (warned.has(key)) continue;
    warned.add(key);
    void (async () => {
      const go = await lume.ui.confirm(
        "This session is open in another tab",
        `The ${one.otherKind === "chat" ? "chat" : "terminal"} in another tab has this session too. Two copies of one session write over each other's history, and each misses what the other does. Cancel keeps both.`,
        { confirm: "Go to the other tab" },
      );
      if (go) await lume.layout.apply({ type: "focus", target: { type: "pane", pane: one.other } }).catch(() => {});
    })().catch(() => {});
  }
}

/** Takes what a session's shell said it runs, from a report of a command or of its whole state. */
function noteLine(session: string, kind: string, details: unknown): boolean {
  const told = record(details);
  const command = kind === "state" ? record(told["command"]) : told;
  const running = kind === "command_started" || (kind === "state" && command["state"] === "running");
  const line = command["command"];
  const program = running && typeof line === "string" ? programOfLine(line) : undefined;
  const before = lines.get(session);
  if (program !== undefined) lines.set(session, program);
  else if (kind !== "state" || told["command"] !== undefined) lines.delete(session);
  if (kind === "command_started" && program !== undefined && typeof line === "string") {
    startedAt.set(session, { at: Date.now(), resumes: RESUMING.test(line), line: true });
  } else if (kind === "command_finished" || (kind === "state" && program === undefined && told["command"] !== undefined)) {
    startedAt.delete(session);
  }
  return lines.get(session) !== before;
}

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

/**
 * What is known of a pane the plugin put an agent in, by the pane: which agent, in
 * which of its two forms, and what the other form needs to go on from there. A terminal
 * the plugin opened is known by this and not by its program's name, which for an agent
 * installed as a script is the name of whatever runs the script.
 */
interface PaneRecord {
  readonly form: "terminal" | "ui";
  readonly agent?: string;
  readonly profile?: string;
  readonly chat?: string;
  readonly cwd?: string;
  /** The agent's own name for the conversation. */
  readonly session?: string;
  /** The terminal's session, for a terminal: its end is the agent's. */
  readonly term?: string;
  /** The kind of work it was started for by another plugin, such as `review`. */
  readonly job?: string;
  /** The distribution of WSL it runs in, where it is not this machine; its folder is a path there. */
  readonly machine?: string;
  /** The name the user gave the agent in a terminal; a chat keeps its own. */
  readonly name?: string;
}

const PANES_KEY = "panes";
let records: Map<string, PaneRecord> | null = null;

async function paneRecords(): Promise<Map<string, PaneRecord>> {
  if (records === null) {
    const kept = record(await lume.kv.get(PANES_KEY).catch(() => null));
    const read = new Map<string, PaneRecord>();
    for (const [pane, value] of Object.entries(kept)) {
      const one = record(value);
      const text = (key: string) => (typeof one[key] === "string" ? { [key]: one[key] as string } : {});
      read.set(pane, {
        // Records were once kept of terminals alone, and did not say so.
        form: one["form"] === "ui" ? "ui" : "terminal",
        ...text("agent"),
        ...text("profile"),
        ...text("chat"),
        ...text("cwd"),
        ...text("session"),
        ...text("term"),
        ...text("machine"),
        ...text("name"),
      });
    }
    records ??= read;
  }
  return records;
}

async function setRecord(pane: string, value: PaneRecord | null): Promise<void> {
  const all = await paneRecords();
  if (value === null) {
    if (!all.delete(pane)) return;
  } else {
    if (JSON.stringify(all.get(pane)) === JSON.stringify(value)) return;
    all.set(pane, value);
  }
  sessionsChanged();
  await lume.kv.set(PANES_KEY, Object.fromEntries(all) as unknown as never).catch(() => {});
}

async function terminalAgents(): Promise<TerminalAgent[]> {
  const names = await programNames();
  const defs = agentsOf(await readConfig());
  const all = await paneRecords();
  const sessions = await lume.sessions.list();
  /** The panes with a session, and whether its program still runs. */
  const live = new Map<string, boolean>();
  const found: TerminalAgent[] = [];
  for (const session of sessions) {
    if (!session.pane) continue;
    live.set(session.pane, !session.exited || live.get(session.pane) === true);
    if (session.exited) continue;
    const known = all.get(session.pane);
    // The terminal's session is known from here on: when it is gone, so is the agent.
    if (known?.form === "terminal" && known.term !== session.session) {
      await setRecord(session.pane, { ...known, term: session.session });
    }
    const def = known?.form === "terminal" ? defs.find((one) => one.id === known.agent) : undefined;
    // What runs in front, if the session said, or what its shell said it runs; otherwise
    // what the terminal started.
    const running = [front.get(session.session), lines.get(session.session), session.program]
      .filter((program): program is string => typeof program === "string")
      .map(plain);
    const program = def ? plain(def.tui.program) : running.find((name) => names.includes(name));
    if (program === undefined) continue;
    const agent = def ?? defs.find((one) => plain(one.tui.program) === program);
    const place = elsewhereOf(session.place);
    found.push({
      pane: session.pane,
      program,
      title: session.title ?? program,
      ...(session.cwd ? { cwd: session.cwd } : {}),
      ...(place ? { place } : {}),
      ...(agent ? { agent: agent.id } : {}),
      session: session.session,
      ...(session.status ? { status: { state: session.status.state, since: session.status.since } } : {}),
    });
  }
  for (const [pane, known] of [...all]) {
    if (known.form !== "terminal" || live.get(pane) === true) continue;
    // A terminal whose program ended, or whose session is gone, runs no agent any more.
    let gone = live.get(pane) === false || known.term !== undefined;
    if (!gone) {
      // A terminal that was just opened has no session until its pane is laid out. It is
      // gone only if its pane is: asked of the layout, which alone knows the panes.
      gone = await showPicture(pane, known.agent).then(
        () => false,
        () => true,
      );
    }
    if (gone) await setRecord(pane, null);
  }
  return found;
}

/** The picture a pane is known by, in its header, its tab and the corner: the agent's. */
function showPicture(pane: string, agent: string | undefined): Promise<unknown> {
  return lume.layout.apply({ type: "pane_icon", pane, icon: pictureOf(agent) });
}

const HEADERS_KEY = "headers";
/** What the header of each agent's pane shows now, by pane. */
let headers: Map<string, string> | null = null;

/**
 * Shows the plugin's things in the header of an agent's pane: the switch between its
 * two forms with the one in use lit, where the agent has both; in a chat whose agent can
 * list its sessions, the button that shows them; and the settings.
 */
async function showHeader(pane: string, form: "terminal" | "ui", both: boolean, sessions = false): Promise<void> {
  headers ??= new Map();
  const listed = form === "ui" && sessions;
  const shown = `${form}:${both}:${listed}`;
  if (headers.get(pane) === shown) return;
  headers.set(pane, shown);
  if (both) await lume.status.set("view", { selected: form }, pane).catch(() => {});
  else await lume.status.clear("view", pane).catch(() => {});
  if (listed) await lume.status.set("sessions", { tooltip: "Sessions" }, pane).catch(() => {});
  else await lume.status.clear("sessions", pane).catch(() => {});
  await lume.status.set("agent-settings", { tooltip: "Agents, profiles and defaults" }, pane).catch(() => {});
}

let syncing: Promise<void> = Promise.resolve();
let syncSoon: number | null = null;

/**
 * Brings the headers in line with the panes that hold an agent now: every one of them
 * has the switch and the settings, in a terminal and in a chat alike, and a pane that
 * holds an agent no more has neither.
 */
async function syncHeadersNow(): Promise<void> {
  if (headers === null) {
    // What an earlier run of the plugin's code showed is looked at again.
    const kept = await lume.kv.get(HEADERS_KEY).catch(() => null);
    headers ??= new Map((Array.isArray(kept) ? kept : []).filter((pane) => typeof pane === "string").map((pane) => [pane as string, ""]));
  }
  const before = [...headers.keys()].sort().join(" ");
  const defs = agentsOf(await readConfig());
  const running = await terminalAgents().catch(() => []);
  const want = new Map<string, { form: "terminal" | "ui"; both: boolean; sessions?: boolean }>();
  for (const agent of running) {
    const def = defs.find((one) => one.id === agent.agent);
    if (!def) continue;
    // On another machine the chat is offered where its program is there, or where the
    // user has yet to let the plugin look; never where it cannot run at all.
    let both = def.acp !== null && runsIn(agent.place);
    if (both && agent.place !== undefined) {
      const there = await foundOf(def, agent.place.machine);
      both = there.acp || there.unknown === true;
    }
    want.set(agent.pane, { form: "terminal", both });
  }
  for (const [pane, known] of await paneRecords()) {
    if (known.form === "ui") {
      want.set(pane, { form: "ui", both: known.agent !== undefined, sessions: known.chat !== undefined && chats.lists(known.chat) });
    } else if (!want.has(pane)) {
      // A terminal the plugin opened, whose program has yet to start.
      const def = defs.find((one) => one.id === known.agent);
      if (def) want.set(pane, { form: "terminal", both: def.acp !== null });
    }
  }
  for (const [pane, shown] of want) await showHeader(pane, shown.form, shown.both, shown.sessions === true);
  for (const pane of [...headers.keys()]) {
    if (want.has(pane)) continue;
    headers.delete(pane);
    await lume.status.clear("view", pane).catch(() => {});
    await lume.status.clear("sessions", pane).catch(() => {});
    await lume.status.clear("agent-settings", pane).catch(() => {});
  }
  const after = [...headers.keys()].sort();
  if (after.join(" ") !== before) await lume.kv.set(HEADERS_KEY, after as unknown as never).catch(() => {});
}

function syncHeaders(): Promise<void> {
  syncing = syncing.then(syncHeadersNow).catch((error: unknown) => {
    lume.log.warn(`the panes' headers were not brought up to date: ${messageOf(error)}`);
  });
  return syncing;
}

function offerSoon(): void {
  if (syncSoon !== null) return;
  syncSoon = lume.timers.setTimeout(() => {
    syncSoon = null;
    void syncHeaders();
  }, 300);
}

/**
 * A chat's view went. Its pane may only be out of sight, where the view is let go of
 * after a while and comes back with the pane: then everything stays as it is. If the
 * pane itself is gone, so is what was known of it.
 */
function chatViewGone(pane: string): void {
  lume.timers.setTimeout(() => {
    void (async () => {
      const known = (await paneRecords()).get(pane);
      if (known?.form !== "ui") return;
      if ((await lume.views.instances(VIEWS.chat)).some((one) => one.pane === pane)) return;
      try {
        // Asked of the layout, which alone knows the panes there are.
        await showPicture(pane, known.agent);
      } catch {
        await setRecord(pane, null);
        await syncHeaders();
      }
    })().catch(() => {});
  }, 600);
}

lume.sessions.onEvent((report) => {
  // A session first heard of by a state report was there before the plugin started.
  if (!heardAt.has(report.session)) heardAt.set(report.session, report.kind === "state" ? 0 : Date.now());
  if (report.kind === "command_started" || report.kind === "command_finished" || report.kind === "state") {
    if (noteLine(report.session, report.kind, report.details)) offerSoon();
  }
  if (report.kind === "foreground" || report.kind === "state") notePid(report.session, report.kind, report.details);
  if (report.kind === "foreground") {
    const details = report.details as { name?: string } | null;
    if (typeof details?.name === "string" && details.name !== "") {
      // What comes to the front without its shell saying it started it began just now.
      if (front.get(report.session) !== details.name && startedAt.get(report.session)?.line !== true) {
        startedAt.set(report.session, { at: Date.now(), resumes: false, line: false });
      }
      front.set(report.session, details.name);
    } else {
      front.delete(report.session);
    }
    offerSoon();
  } else if (report.kind === "exit") {
    front.delete(report.session);
    lines.delete(report.session);
    startedAt.delete(report.session);
    heardAt.delete(report.session);
    livePids.delete(report.session);
    onSession.delete(report.session);
    if (report.pane !== undefined) cameAt.delete(report.pane);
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
  if (report.kind === "bell") bells.set(report.session, Date.now());
  if (report.kind === "exit") bells.delete(report.session);
  if (TOLD_ON.has(report.kind)) sessionsChanged();
});

// What was shown before the plugin's code last stopped is looked at again as it starts:
// chats whose panes went meanwhile are forgotten, and the headers brought up to date.
void (async () => {
  const open = await lume.views.instances(VIEWS.chat).catch(() => []);
  for (const [pane, known] of [...(await paneRecords())]) {
    if (known.form === "ui" && !open.some((one) => one.pane === pane)) chatViewGone(pane);
  }
  offerSoon();
})();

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

function newTicket(): string {
  return `s${Date.now().toString(36)}${nextTicket++}`;
}

/** How long a chat that was out of sight is given to have its agent running again. */
const CHAT_WAKE_MS = 15_000;
/** How long a session that was started for a message is given to take it. */
const START_WAIT_MS = 2 * 60_000;

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => lume.timers.setTimeout(() => resolve(), ms));
}

/**
 * A message for an agent that is shown as a chat. The user is asked first, with the
 * agent's name and the start of the text; then it is said in the chat as if typed there.
 */
async function sendToChat(
  pane: string,
  chat: string,
  agentId: string | undefined,
  text: string,
  permitted = false,
): Promise<{ ticket: string; pane: string; program: string }> {
  const about = chats.about(chat);
  if (about?.busy) {
    throw new lume.LumeError(ERRORS.busy, "The agent in that chat is still working on the last message.", { pane });
  }
  const label = about?.label ?? agentsOf(await readConfig()).find((one) => one.id === agentId)?.label ?? "the agent";
  const ticket = newTicket();
  const outcome: Outcome = { state: "waiting" };
  sends.set(ticket, outcome);
  void (async () => {
    // Under a permit the user agreed already, to this pane and for a time.
    const ok = permitted || (await lume.ui.confirm(`Send this to ${label}?`.slice(0, 80), shownText(text), { confirm: "Send" }));
    if (!ok) {
      outcome.state = "declined";
      return;
    }
    if (!chats.about(chat)?.ready) {
      // A chat that is out of sight may have let go of its agent: shown, it starts again.
      await lume.layout.apply({ type: "focus", target: { type: "pane", pane } }).catch(() => {});
      const until = Date.now() + CHAT_WAKE_MS;
      while (!chats.about(chat)?.ready && Date.now() < until) await pause(250);
    }
    chats.sendTo(chat, text);
    outcome.state = "sent";
  })().catch((error: unknown) => {
    outcome.state = "failed";
    outcome.message = messageOf(error);
  });
  return { ticket, pane, program: agentId ?? "agent" };
}

/** Every agent session a caller can address, and what a new one or a run can be. */
async function targets(): Promise<Targets> {
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current);
  const found = new Map<string, Found>();
  await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent))));
  const sessions: TargetSession[] = (await terminalAgents().catch(() => [])).map((one) => ({
    id: one.pane,
    pane: one.pane,
    kind: "terminal" as const,
    ...(one.agent ? { agent: one.agent } : {}),
    // One on another machine is named with it, so that it is not taken for one here.
    label: namedWith(defs.find((agent) => agent.id === one.agent)?.label ?? one.program, one.place),
    title: one.title,
    ...(one.cwd ? { cwd: one.cwd } : {}),
    ...(one.place ? { place: one.place } : {}),
  }));
  // A chat that several panes show is one session, told once.
  const told = new Set<string>();
  for (const [pane, known] of await paneRecords()) {
    if (known.form !== "ui" || known.chat === undefined || known.agent === undefined || told.has(known.chat)) continue;
    told.add(known.chat);
    const about = chats.about(known.chat);
    const label = about?.label ?? defs.find((agent) => agent.id === known.agent)?.label ?? known.agent;
    const cwd = about?.cwd ?? known.cwd;
    sessions.push({
      id: known.chat,
      pane,
      kind: "chat",
      agent: known.agent,
      label,
      title: about?.title ?? label,
      ...(cwd ? { cwd } : {}),
      busy: about?.busy === true,
    });
  }
  return {
    sessions,
    starts: startsOf(current, here.key, (agent) => found.get(agent.id)),
    jobs: jobsOf(current, here.key),
  };
}

lume.services.export("targets", () => targets() as unknown as never);

// ---------------------------------------------------------------------------------
// How each agent session stands, for the plugins that list them
// ---------------------------------------------------------------------------------

/** An agent session as other plugins are told of it, with how it stands. */
interface AgentSession {
  /** The conversation's id for a chat; `term:` and the terminal's session for a terminal. */
  readonly key: string;
  readonly pane: string;
  /** The terminal's session, for an agent in a terminal. */
  readonly session?: string;
  readonly kind: "chat" | "terminal";
  readonly agent?: string;
  /** The provider its profile names, where it names one: `ollama` for a local model. */
  readonly provider?: string;
  readonly label: string;
  readonly title: string;
  /** The title is one the user gave it. */
  readonly named?: boolean;
  /** The agent's mark, as SVG text whose `currentColor` is the text's; none for an agent the user added. */
  readonly icon?: string;
  readonly state: SessionState;
  /** When it came to that state, in milliseconds since 1970. */
  readonly since: number;
  readonly cwd?: string;
  readonly place?: Elsewhere;
  readonly subs: readonly SubSession[];
  /** The files its tools changed, its subagents' included. */
  readonly touched: readonly string[];
  /** The kind of work another plugin started it for, such as `review`. */
  readonly job?: string;
}

/** An agent's mark for a session of it, where it has one. */
function markFor(agent: string | undefined): { icon?: string } {
  const icon = agent === undefined ? undefined : markOf(agent);
  return icon === undefined ? {} : { icon };
}

/** Session reports after which the sessions may stand otherwise. */
const TOLD_ON = new Set(["program_status", "bell", "exit", "foreground", "title"]);
/** How long changes that come together are gathered before other plugins are told once. */
const TELL_MS = 100;

/** When each terminal last rang its bell, by session. */
const bells = new Map<string, number>();
/** How agents that say their work only in their terminal's title stand, by session. */
const titled = new TitleWork();
/** When the user last had each pane in front of them, by pane. */
const seen = new Map<string, number>();
/** The pane with the keyboard, as last told. */
let focused: string | null = null;
const since = new Since();

/** What each chat's tools last changed, and its subagents, told while its conversation is let go. */
const lastWork = new LastWork();

/** The kind of work each chat another plugin started is for, by its pane, until the chat is shown. */
const startedFor = new Map<string, string>();
let toldRevision = 0;
let toldText = "";
let telling: number | null = null;

async function agentSessions(): Promise<AgentSession[]> {
  const defs = agentsOf(await readConfig());
  const now = Date.now();
  // A pane the user is looking at is seen as it changes.
  const seenAt = (pane: string) => (pane === focused ? now : seen.get(pane));
  const found: AgentSession[] = [];
  const terminals = await terminalAgents().catch(() => []);
  titled.keep(terminals.map((one) => one.session));
  for (const one of terminals) {
    const key = `term:${one.session}`;
    // A program that reports its work is believed; Claude Code says it in its title.
    const status = one.status ?? titled.read(one.session, titleWork(one.agent, one.title), now);
    const told = terminalState(status, bells.get(one.session), seenAt(one.pane));
    // Switched from a chat, it is the chat's session: the name given there holds.
    const known = (await paneRecords()).get(one.pane);
    const chat = known?.chat === undefined ? null : chats.about(known.chat);
    const name = known?.name ?? (chat?.named ? chat.title : undefined);
    found.push({
      key,
      pane: one.pane,
      session: one.session,
      kind: "terminal",
      ...(one.agent ? { agent: one.agent } : {}),
      label: namedWith(defs.find((agent) => agent.id === one.agent)?.label ?? one.program, one.place),
      title: name ?? one.title,
      ...(name !== undefined ? { named: true } : {}),
      ...markFor(one.agent),
      state: told.state,
      since: since.of(key, told.state, now, told.since),
      ...(one.cwd ? { cwd: one.cwd } : {}),
      ...(one.place ? { place: one.place } : {}),
      subs: [],
      touched: [],
    });
  }
  // A chat that several panes show is one session: told once, with the pane in front if it is one.
  const shownIn = new Map<string, string>();
  for (const [pane, known] of await paneRecords()) {
    if (known.form !== "ui" || known.chat === undefined) continue;
    if (!shownIn.has(known.chat) || pane === focused) shownIn.set(known.chat, pane);
  }
  for (const [pane, known] of await paneRecords()) {
    if (known.form !== "ui" || known.chat === undefined || known.agent === undefined || shownIn.get(known.chat) !== pane) continue;
    const about = chats.about(known.chat);
    const status = chats.status(known.chat);
    const label = about?.label ?? defs.find((agent) => agent.id === known.agent)?.label ?? known.agent;
    const cwd = about?.cwd ?? known.cwd;
    const { turned, ...work } = lastWork.of(known.chat, status?.blocks ?? null);
    // A chat let go of while out of sight is told as it was: ready after its turn, if it had one.
    const state = status ? chatState(status.phase, status.questions, turned || status.turnEndedAt !== undefined) : turned ? "done" : "idle";
    found.push({
      key: known.chat,
      pane,
      kind: "chat",
      agent: known.agent,
      ...(status?.provider ? { provider: status.provider } : {}),
      label,
      title: about?.title ?? label,
      ...(about?.named ? { named: true } : {}),
      ...markFor(known.agent),
      state,
      since: since.of(known.chat, state, now, state === "done" ? status?.turnEndedAt : undefined),
      ...(cwd ? { cwd } : {}),
      ...work,
      ...(known.job ? { job: known.job } : {}),
    });
  }
  since.keep(found.map((one) => one.key));
  lastWork.keep(found.map((one) => one.key));
  return found;
}

/** Tells other plugins, shortly and once for changes that come together, that the sessions changed. */
function sessionsChanged(): void {
  if (telling !== null) return;
  telling = lume.timers.setTimeout(() => {
    telling = null;
    void agentSessions()
      .then((now) => {
        const text = JSON.stringify(now);
        if (text === toldText) return;
        toldText = text;
        toldRevision += 1;
        return lume.services.notify("sessions", { revision: toldRevision });
      })
      .catch((error: unknown) => lume.log.warn(`other plugins were not told of the sessions: ${messageOf(error)}`));
  }, TELL_MS);
}

lume.services.export("sessions", () => agentSessions() as unknown as never);

lume.panes.onFocus((now) => {
  const at = Date.now();
  // The pane that had the keyboard was looked at until now.
  if (focused !== null) seen.set(focused, at);
  focused = now?.pane ?? null;
  if (focused !== null) seen.set(focused, at);
  sessionsChanged();
});

lume.panes
  .focused()
  .then((now) => {
    focused = now?.pane ?? null;
  })
  .catch(() => {});

// A new session for a message: a chat in a tab of its own, with a profile or an agent,
// that is told the message as soon as its agent is ready. The message is held here by
// the ticket, since a view's own state is small; the ticket's outcome says how it went.
// Asked for in a terminal, it is the agent's own program in a tab, told nothing.
lume.services.export("start", async (args) => {
  const asked = record(args);
  const given = asked["text"];
  if (given !== undefined && given !== null && typeof given !== "string") {
    throw new lume.LumeError("invalid", "What is said in a new session is text.");
  }
  // Without text the chat is opened ready, with nothing said in it.
  const text = typeof given === "string" ? given : "";
  if (text.length > TEXT_MAX) {
    throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
  }
  const form = asked["form"];
  if (form !== undefined && form !== null && form !== "chat" && form !== "terminal") {
    throw new lume.LumeError("invalid", "A new session is shown as a chat or in a terminal.");
  }
  const inTerminal = form === "terminal";
  if (inTerminal && text.trim() !== "") {
    throw new lume.LumeError("invalid", "What is said in a new session is said in a chat: a terminal is told nothing.");
  }
  const job = asked["job"];
  // A folder over SSH or on a server is not one here: no chat is opened for it. One in a
  // distribution of WSL has its chat's agent run there.
  const there = askedElsewhere(asked);
  if (there && !runsIn(there)) cannotRunThere("A new agent session", there);
  // A folder that was named is on the machine named with it; otherwise the workspace's.
  const place =
    typeof asked["cwd"] === "string" && asked["cwd"] !== ""
      ? { cwd: asked["cwd"], ...(there ? { machine: there.machine } : {}) }
      : await folderForNew();
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current);
  const found = new Map<string, Found>();
  await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent, place.machine))));
  const picked = pickStart(current, here.key, (agent) => found.get(agent.id), {
    ...(typeof asked["profile"] === "string" ? { profile: asked["profile"] } : {}),
    ...(typeof asked["agent"] === "string" ? { agent: asked["agent"] } : {}),
    ...(job === "review" || job === "commit" || job === "pr" || job === "sessions" ? { job } : {}),
    ...(inTerminal ? { form: "terminal" as const } : {}),
  });
  const cwd = place.cwd;
  if (inTerminal) {
    const pane = await openTerminal(picked.agent, cwd, {
      profile: picked.profile,
      ...(place.machine ? { machine: place.machine } : {}),
    });
    return { pane };
  }
  const ticket = newTicket();
  const saying = text.trim() !== "";
  // With nothing to say, there is nothing to wait for: the chat is the outcome.
  const outcome: Outcome = { state: saying ? "waiting" : "sent" };
  sends.set(ticket, outcome);
  if (saying) {
    chats.expect(ticket, text, (sent, message) => {
      if (outcome.state !== "waiting") return;
      outcome.state = sent ? "sent" : "failed";
      if (!sent && message !== undefined) outcome.message = message;
    });
    lume.timers.setTimeout(() => {
      if (outcome.state !== "waiting") return;
      chats.forget(ticket);
      outcome.state = "failed";
      outcome.message = `${picked.agent.label} was not ready to take the message in time. It is not sent; the chat is open.`;
    }, START_WAIT_MS);
  }
  const state: ChatState = {
    agent: picked.agent.id,
    ...(picked.profile ? { profile: picked.profile.id } : {}),
    cwd,
    ...(place.machine ? { machine: place.machine } : {}),
    ...(saying ? { kick: ticket } : {}),
  };
  let opened: Awaited<ReturnType<typeof lume.ui.openView>>;
  try {
    opened = await lume.ui.openView(VIEWS.chat, { state: state as unknown as never, place: "tab", title: picked.agent.label });
  } catch (error) {
    chats.forget(ticket);
    sends.delete(ticket);
    throw error;
  }
  showPicture(opened.pane, picked.agent.id).catch(() => {});
  if (typeof job === "string" && job !== "sessions") startedFor.set(opened.pane, job);
  return { ticket, pane: opened.pane };
});

// What a new session in a folder can be, for a menu of them: each agent found on the
// folder's machine, as a chat and in a terminal, with its mark to draw beside its name.
// Nothing asks the user: an agent on a machine the plugin may not run programs on yet is
// not listed, and a folder over SSH or on a server has none.
/** What a pane's tab is called: the name the user gave its chat's session, or the agent's. */
function tabName(chat: string | undefined, label: string): string {
  const about = chat === undefined ? null : chats.about(chat);
  return about?.named && about.title ? about.title : label;
}

/** The longest name the user gives a session. */
const NAME_MAX = 120;

/**
 * Names an agent session, by its key, or takes the name away (`title` null or empty) for
 * the agent's own. The pane's tab is named with it. A chat's agent that keeps titles is
 * given it too, and lists the session by it: `agent` in the answer says whether it was.
 */
lume.services.export("rename", async (args) => {
  const asked = record(args);
  const key = asked["key"];
  const given = asked["title"];
  if (typeof key !== "string" || key === "") throw new lume.LumeError("invalid", "A session is named by its key.");
  if (given !== undefined && given !== null && typeof given !== "string") {
    throw new lume.LumeError("invalid", "A session's name is text.");
  }
  const trimmed = typeof given === "string" ? given.trim() : "";
  if (trimmed.length > NAME_MAX) throw new lume.LumeError("too_large", `A session's name is at most ${NAME_MAX} characters.`);
  const title = trimmed === "" ? null : trimmed;
  const found = (await agentSessions()).find((one) => one.key === key);
  if (!found) throw new lume.LumeError(ERRORS.noSession, "There is no such agent session.");
  let agent = false;
  if (found.kind === "chat") {
    agent = await chats.rename(found.key, title);
  } else {
    const known = (await paneRecords()).get(found.pane);
    const { name: _old, ...rest } = known ?? { form: "terminal" as const };
    await setRecord(found.pane, title === null ? rest : { ...rest, name: title });
    // A terminal switched from a chat is the chat's session: the chat takes the name too.
    if (known?.chat !== undefined && chats.about(known.chat) !== null) {
      agent = await chats.rename(known.chat, title).catch(() => false);
    }
  }
  // Without a name of the user's, the tab is named for the agent again, as it was opened.
  const label = agentsOf(await readConfig()).find((one) => one.id === found.agent)?.label;
  await lume.layout.apply({ type: "pane_rename", pane: found.pane, title: title ?? label ?? null }).catch(() => {});
  sessionsChanged();
  return { title: title ?? "", agent } as unknown as never;
});

lume.services.export("starts", async (args) => {
  const asked = record(args);
  const there = askedElsewhere(asked);
  if (there && !runsIn(there)) return { starts: [] };
  const cwd = typeof asked["cwd"] === "string" && asked["cwd"] !== "" ? asked["cwd"] : undefined;
  const named = typeof asked["workspace"] === "string" && asked["workspace"] !== "" ? asked["workspace"] : undefined;
  // The workspace's own choices decide which agents are on: the one named, or the one in use.
  const here = cwd !== undefined || named !== undefined ? null : await workspace();
  const key = here?.key ?? workspaceKey({ name: named ?? "", root: cwd ?? null });
  const machine = here ? here.machine : there?.machine;
  const current = await readConfig();
  const defs = agentsOf(current).filter((agent) => enabled(current, key, agent.id));
  const found = new Map<string, Found>();
  await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent, machine))));
  const starts = choicesOf(current, key, (agent) => found.get(agent.id)).map((choice) => {
    const icon = markOf(choice.agent);
    return icon === undefined ? choice : { ...choice, icon };
  });
  return { starts } as unknown as never;
});

/**
 * What the agent of a chat said last, by the chat's key: the text of its latest turn, how
 * the chat stands, and when that turn ended (milliseconds since 1970), if it has.
 */
lume.services.export("reply", async (args) => {
  const key = record(args)["key"];
  if (typeof key !== "string" || key === "") throw new lume.LumeError("invalid", "`key` names a chat.");
  const listed = (await agentSessions()).find((one) => one.key === key && one.kind === "chat");
  if (!listed) throw new lume.LumeError("not_found", "There is no such chat open.");
  const status = chats.status(key);
  return {
    state: listed.state,
    text: lastWork.reply(key, status?.blocks ?? null),
    // A chat that let go of its conversation says when it came to its state instead.
    ...(status?.turnEndedAt !== undefined
      ? { at: status.turnEndedAt }
      : status === null && (listed.state === "done" || listed.state === "idle")
        ? { at: listed.since }
        : {}),
  } as unknown as never;
});

// A run has no pane: its text is asked for by its ticket, a piece at a time, each ask
// held open a short while for more.
lume.services.export("run", async (args) => {
  const asked = record(args);
  const there = askedElsewhere(asked);
  if (there && !runsIn(there)) cannotRunThere("The agent", there);
  const job = asked["job"];
  const started = await runs.start({
    prompt: typeof asked["prompt"] === "string" ? asked["prompt"] : "",
    ...(typeof asked["profile"] === "string" ? { profile: asked["profile"] } : {}),
    ...(job === "review" || job === "commit" || job === "pr" || job === "sessions" ? { job } : {}),
    ...(typeof asked["cwd"] === "string" ? { cwd: asked["cwd"] } : {}),
    ...(there ? { machine: there.machine } : {}),
    allow: asked["allow"] === "profile" ? "profile" : "deny",
  } satisfies RunArgs);
  return started as unknown as never;
});

lume.services.export("result", async (args) => {
  const asked = record(args);
  const ticket = asked["ticket"];
  if (typeof ticket !== "string") throw new lume.LumeError("invalid", "A run is asked about by its ticket.");
  const step = await runs.step(ticket, typeof asked["after"] === "number" ? asked["after"] : 0, asked["cancel"] === true);
  return step as unknown as never;
});

// The plugin's words on the command line.
lume.commands.register("cli-run", async (args) => (await runVerb(runs, args)) as unknown as never);

lume.commands.register("cli-list", async (args) => {
  // A word that was called again has nothing more to say.
  if (record(args)["next"] !== undefined) return { code: 0 };
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current);
  const states = new Map<string, ListRow["state"]>();
  await Promise.all(
    defs.map(async (agent) => {
      states.set(agent.id, enabled(current, here.key, agent.id) ? agentState(await foundOf(agent)) : "off");
    }),
  );
  const rows: ListRow[] = [
    ...current.profiles.map((profile) => ({
      kind: "profile" as const,
      id: profile.id,
      agent: profile.agent,
      name: profile.name,
      state: states.get(profile.agent) ?? ("missing" as const),
    })),
    ...defs.map((agent) => ({ kind: "agent" as const, id: agent.id, name: agent.label, state: states.get(agent.id) ?? ("missing" as const) })),
  ];
  return { out: listLines(rows), code: 0 };
});

// ---------------------------------------------------------------------------------
// Permits: the user's word, given once, that sends to some panes need no asking
// ---------------------------------------------------------------------------------

/**
 * A permit another plugin was given: the panes it covers, until when, and for the
 * terminals among them the grant Lume gave for typing into them.
 */
interface Permit {
  readonly panes: readonly string[];
  readonly until: number;
  readonly grant?: string;
}

const PERMITS_KEY = "permits";
/** How long a permit lasts when its asker names no time, and the longest, in minutes. */
const PERMIT_MINUTES = 120;
const PERMIT_MINUTES_MAX = 8 * 60;
/** How long after a paste its Enter is typed: some agents miss one that comes with it. */
const ENTER_AFTER_MS = 150;

/** The permits in force. They are kept, so that they outlast this code being stopped. */
let permits: Map<string, Permit> | null = null;

async function knownPermits(): Promise<Map<string, Permit>> {
  if (permits === null) {
    const kept = (await lume.kv.get(PERMITS_KEY).catch(() => null)) as Record<string, Permit> | null;
    permits = new Map(Object.entries(kept ?? {}));
  }
  const now = Date.now();
  for (const [token, permit] of [...permits]) if (permit.until <= now) permits.delete(token);
  return permits;
}

async function keepPermits(): Promise<void> {
  await lume.kv.set(PERMITS_KEY, Object.fromEntries(await knownPermits()) as never);
}

function newPermit(): string {
  const part = () => Math.floor(Math.random() * 0xffffffff).toString(36);
  return `permit-${Date.now().toString(36)}-${part()}${part()}${part()}`;
}

// Asked by a plugin that carries work from agent to agent while the user is away. The
// user is asked once, shown the panes, why and for how long. Their yes covers sends to
// those panes only, each only while an agent is ready there.
lume.services.export("permit", async (args) => {
  const asked = args as { panes?: unknown; reason?: unknown; minutes?: unknown } | null;
  const wanted = Array.isArray(asked?.panes) ? [...new Set(asked.panes.filter((one): one is string => typeof one === "string"))] : [];
  if (wanted.length === 0) throw new lume.LumeError("invalid", "A permit names the panes it is for.");
  const reason = typeof asked?.reason === "string" ? asked.reason.slice(0, 300) : "";
  const minutes = Math.min(PERMIT_MINUTES_MAX, Math.max(1, typeof asked?.minutes === "number" ? Math.floor(asked.minutes) : PERMIT_MINUTES));
  const records = await paneRecords();
  const terminals = await terminalAgents();
  const typed: string[] = [];
  const told: string[] = [];
  for (const pane of wanted) {
    const shown = records.get(pane);
    if (shown?.form === "ui" && shown.chat !== undefined) {
      told.push(chats.about(shown.chat)?.title ?? shown.agent ?? pane);
    } else if (terminals.some((one) => one.pane === pane)) {
      typed.push(pane);
    } else {
      throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
    }
  }
  // Typing into terminals is Lume's to allow: it asks, and names the panes itself.
  let grant: string | null = null;
  if (typed.length > 0) {
    grant = await lume.panes.grant(typed, { ...(reason ? { reason } : {}), minutes });
    if (grant === null) return { permit: null };
  }
  if (told.length > 0) {
    const ok = await lume.ui.confirm(
      "Send to these chats without asking?",
      `${reason ? `${reason}\n\n` : ""}For the next ${minutes} minutes, messages are sent to: ${told.join(", ")}. You are not shown them first.`.slice(0, 1000),
      { confirm: "Allow" },
    );
    if (!ok) {
      if (grant !== null) await lume.panes.revoke(grant).catch(() => {});
      return { permit: null };
    }
  }
  const token = newPermit();
  (await knownPermits()).set(token, { panes: wanted, until: Date.now() + minutes * 60_000, ...(grant !== null ? { grant } : {}) });
  await keepPermits();
  return { permit: token, minutes };
});

lume.services.export("permit.end", async (args) => {
  const token = (args as { permit?: unknown } | null)?.permit;
  if (typeof token !== "string") return null;
  const known = await knownPermits();
  const permit = known.get(token);
  if (!permit) return null;
  known.delete(token);
  if (permit.grant !== undefined) await lume.panes.revoke(permit.grant).catch(() => {});
  await keepPermits();
  return null;
});

/**
 * The permit a send names, if it covers the pane and the agent there is ready for a
 * message: one at work would have it typed over what it is doing, and one that waits on
 * the user would take it for their answer.
 */
async function permitFor(token: string, pane: string): Promise<Permit> {
  const permit = (await knownPermits()).get(token);
  if (!permit || !permit.panes.includes(pane)) {
    throw new lume.LumeError("denied", "The permit has ended, or is not for that pane.", { pane });
  }
  const state = (await agentSessions()).find((one) => one.pane === pane)?.state;
  if (state === "work") throw new lume.LumeError(ERRORS.busy, "The agent there is still working.", { pane });
  if (state === "wait") throw new lume.LumeError(ERRORS.blocked, "The agent there waits for your answer.", { pane });
  return permit;
}

// A send answers at once with a ticket, and its outcome is asked for apart: the user
// is shown the text before it is typed, and may take longer to read it than a call
// between plugins may take. With a permit that covers the pane, nothing is asked.
lume.services.export("send", async (args) => {
  const asked = args as { pane?: unknown; text?: unknown; permit?: unknown } | null;
  const pane = asked?.pane;
  const text = asked?.text;
  if (typeof pane !== "string" || typeof text !== "string" || text.trim() === "") {
    throw new lume.LumeError("invalid", "A send names a pane and has some text.");
  }
  if (text.length > TEXT_MAX) {
    throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
  }
  const permit = typeof asked?.permit === "string" ? await permitFor(asked.permit, pane) : null;
  // A pane that shows an agent as a chat is told through the chat.
  const shown = (await paneRecords()).get(pane);
  if (shown?.form === "ui" && shown.chat !== undefined) {
    return sendToChat(pane, shown.chat, shown.agent, text, permit !== null);
  }
  // Only into a terminal that runs an agent now: never into a shell, which would run it.
  const agent = (await terminalAgents()).find((one) => one.pane === pane);
  if (!agent) {
    throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
  }
  const ticket = newTicket();
  const outcome: Outcome = { state: "waiting" };
  sends.set(ticket, outcome);
  // Pasted as one piece, so its line breaks do not send it early, and then sent: one
  // thing typed, so the user is asked once.
  const pasted = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~`;
  // Under a permit nothing is asked, so the Enter can come a moment after the paste.
  const grant = permit?.grant;
  const typing =
    grant === undefined
      ? lume.panes.write(pane, `${pasted}\r`)
      : lume.panes
          .write(pane, pasted, { grant })
          .then(() => pause(ENTER_AFTER_MS))
          .then(() => lume.panes.write(pane, "\r", { grant }));
  typing.then(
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

/** A folder of this machine to work in, for a terminal here that did not say its own. */
async function folderHere(): Promise<string> {
  const place = await folderForNew();
  if (place.machine) fail(ERRORS.noFolder, "The terminal has not said which folder it is in.");
  return place.cwd;
}

/** The folder a new session works in, and the distribution of WSL it is in, where it is one. */
async function folderForNew(): Promise<{ cwd: string; machine?: string }> {
  const here = await workspace();
  if (here.root) return { cwd: here.root, ...(here.machine ? { machine: here.machine } : {}) };
  const folder = await someFolder();
  if (!folder) {
    fail(ERRORS.noFolder, "There is no folder to work in: set the workspace's folder, or open a terminal in the project first.");
  }
  return { cwd: folder };
}

/**
 * Opens a terminal that runs an agent's own program, in a pane's place or in a tab, started
 * as a profile says where one is given. The pane is called by the agent's name and
 * known by its picture, and what of the profile the program was not given is said.
 */
async function openTerminal(
  agent: AgentDef,
  cwd: string,
  with_: { profile?: Profile | null; session?: string; chat?: string; instead?: string; machine?: string },
): Promise<string> {
  const profile = with_.profile ?? null;
  const machine = with_.machine;
  // A new session is begun under an id the plugin chose, where the agent takes one: the
  // terminal is then known to be on it.
  const fresh = with_.session === undefined ? freshSession(agent) : undefined;
  const launch = terminalLaunch(agent, profile, with_.session, machine === undefined && onWindows(cwd), fresh);
  const session = with_.session ?? fresh;
  const spawn = () =>
    lume.sessions.spawn(undefined, {
      program: agent.tui.program,
      args: launch.args,
      cwd,
      ...(Object.keys(launch.env).length > 0 ? { env: launch.env } : {}),
      // In a pane's place the program starts at that pane's size, and draws its first
      // screen once: not at half of it beside the pane and again as it grows.
      ...(with_.instead === undefined ? { place: "tab" as const } : { place: "instead" as const, pane: with_.instead }),
      ...(machine === undefined ? {} : { machine }),
    });
  let opened: Awaited<ReturnType<typeof lume.sessions.spawn>>;
  try {
    try {
      opened = await spawn();
    } catch (error) {
      // In a distribution the user has yet to let the plugin run its programs, they are
      // asked, as this is what they asked for.
      if (machine === undefined || !notAllowedThere(error)) throw error;
      if (!(await allowOn(machine))) fail(ERRORS.notAllowed, `${agent.label} was not allowed to run there.`);
      opened = await spawn();
    }
  } catch (error) {
    const code = codeOf(error);
    if (code === "not_found") {
      fail(ERRORS.notInstalled, `\`${agent.tui.program}\` was not found ${machine === undefined ? "on this machine" : "there"}.`);
    }
    if (code === "denied") {
      fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${agent.tui.program}\` for this plugin. Allow it in the plugin's settings view.`);
    }
    throw error;
  }
  await setRecord(opened.pane, {
    form: "terminal",
    agent: agent.id,
    cwd,
    ...(profile ? { profile: profile.id } : {}),
    ...(with_.chat ? { chat: with_.chat } : {}),
    ...(session ? { session } : {}),
    ...(typeof opened.session === "string" ? { term: opened.session } : {}),
    ...(machine === undefined ? {} : { machine }),
  });
  cameAt.set(opened.pane, Date.now());
  await showHeader(opened.pane, "terminal", agent.acp !== null);
  lume.layout.apply({ type: "pane_rename", pane: opened.pane, title: tabName(with_.chat, agent.label) }).catch(() => {});
  showPicture(opened.pane, agent.id).catch(() => {});
  const note = profile ? skippedNote(profile, launch.skipped) : undefined;
  if (note !== undefined) lume.ui.toast(note, "warning").catch(() => {});
  return opened.pane;
}

async function openChat(state: ChatState, title: string): Promise<void> {
  await lume.ui.openView(VIEWS.chat, { state: state as unknown as never, place: "tab", title });
}

/**
 * Opens a new session: with an agent or a profile that was asked for, or else with what
 * new sessions use here, in the form that was asked for or that those say.
 */
async function newSession(agentId?: string, profileId?: string, view?: ViewKind): Promise<void> {
  const current = await readConfig();
  const here = await workspace();
  const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
  const fallback = await fallbackView();
  let picked = resolve(current, here.key, fallback);
  if (agentId === undefined && profileId === undefined && !picked.profile && !defaultsFor(current, here.key).agent) {
    // Nothing was chosen for new sessions: the first agent that is on the machine.
    const found = await Promise.all(defs.map((agent) => foundOf(agent)));
    const usable = (agent: AgentDef) => {
      const at = defs.findIndex((one) => one.id === agent.id);
      return at >= 0 && Boolean(found[at]?.acp || found[at]?.tui);
    };
    picked = resolve(current, here.key, fallback, "sessions", usable);
  }
  const profile =
    profileId !== undefined ? (current.profiles.find((one) => one.id === profileId) ?? null) : agentId === undefined ? picked.profile : null;
  if (profileId !== undefined && profile === null) fail(ERRORS.noProfile, `There is no profile called ${profileId}.`);
  const wanted = profile?.agent ?? agentId ?? picked.agent?.id;
  const agent = defs.find((one) => one.id === wanted) ?? null;
  if (profile !== null && agent === null) {
    fail(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
  }
  const shown = view ?? profile?.view ?? picked.view;
  if (agent === null) {
    // Nothing to start with: the chat view says so, and offers the choice.
    await openChat({}, "Agent");
    return;
  }
  // An agent with nothing to speak for it in a chat is opened as what it can be.
  const place = await folderForNew();
  const there = shown === "ui" ? await foundOf(agent, place.machine) : null;
  if (shown === "terminal" || (there !== null && there.tui && !there.acp && !there.unknown)) {
    await openTerminal(agent, place.cwd, { profile, ...(place.machine ? { machine: place.machine } : {}) });
    return;
  }
  await openChat({ agent: agent.id, ...(profile ? { profile: profile.id } : {}) }, agent.label);
}

/** Whether a failure is that the user has yet to let the plugin run its programs on a machine. */
function notAllowedThere(error: unknown): boolean {
  return error instanceof lume.LumeError && error.code === "machine_not_allowed";
}

/** Asks the user to let the plugin run the agents' programs on a machine, as they asked for something there. */
async function allowOn(machine: string): Promise<boolean> {
  const allowed = await lume.machines.allow(machine, "to run your coding agents there");
  if (allowed) lookAgainOn(machine);
  return allowed;
}

/** Where the session in a pane is, if that is another machine. */
async function placeOfPane(pane: string): Promise<Elsewhere | undefined> {
  const sessions = await lume.sessions.list().catch(() => []);
  const session = sessions.find((one) => one.pane === pane && !one.exited);
  return elsewhereOf(session?.place);
}

/**
 * A terminal that runs an agent becomes that agent's chat, where the terminal was. One
 * in a distribution of WSL has its chat's agent run there, in the same folder; one over
 * SSH or on a Rex server cannot become a chat.
 */
async function toUi(pane: string): Promise<void> {
  const current = await readConfig();
  const before = (await paneRecords()).get(pane);
  const known = before?.form === "terminal" ? before : undefined;
  const running = (await terminalAgents()).find((one) => one.pane === pane);
  const defs = agentsOf(current);
  const agent = defs.find((one) => one.id === known?.agent) ?? defs.find((one) => running && plain(one.tui.program) === running.program);
  if (!agent) fail(ERRORS.notRunning, "No coding agent that the plugin knows is running in that pane.");
  const there = running?.place ?? (await placeOfPane(pane));
  if (there && !runsIn(there)) cannotRunThere(`${agent.label} as a chat`, there);
  if (!agent.acp) {
    fail(ERRORS.notInstalled, `${agent.label} has no program set that the chat can talk to. Set one in the plugin's settings view.`);
  }
  if (there) {
    // The chat's agent runs where the terminal's does, once it is there and may be run.
    let found = await foundOf(agent, there.machine);
    if (!found.acp && found.unknown) {
      if (!(await allowOn(there.machine))) return;
      found = await foundOf(agent, there.machine);
    }
    if (!found.acp) {
      fail(ERRORS.notInstalled, `\`${agent.acp.program}\`, which the chat talks to, was not found on ${there.label}.`);
    }
  }
  const folder = there ? (there.folder ?? (known?.machine === there.machine ? known.cwd : undefined)) : undefined;
  if (there && folder === undefined) {
    fail(ERRORS.noFolder, `The terminal on ${there.label} has not said which folder it is in.`);
  }
  const cwd = folder ?? running?.cwd ?? known?.cwd ?? (await folderHere());
  // The session the agent itself last said it is on, or the one it was opened with.
  const session = (running ? onSession.get(running.session) : undefined) ?? known?.session;
  const began = session === undefined && running ? await agentBegan(running) : undefined;
  const ok = await lume.ui.confirm(
    `Show ${agent.label} as a chat?`,
    session || canResume(agent)
      ? "The agent's program in this terminal is ended, and the chat goes on with its conversation where the agent can hand it over."
      : "The agent's program in this terminal is ended. This agent cannot hand its conversation over, so the chat starts a new one.",
    { confirm: "Show as chat" },
  );
  if (!ok) return;
  // A chat that follows the session there becomes the one that goes on with it, so that
  // the session is open once, and shown in that chat's tabs too.
  const chat = (session ? chats.followerOf(agent.id, session) : undefined) ?? known?.chat;
  const state: ChatState = {
    ...(chat ? { chat } : {}),
    agent: agent.id,
    ...(known?.profile ? { profile: known.profile } : {}),
    cwd,
    ...(session ? { session } : {}),
    ...(there ? { machine: there.machine } : {}),
    fromTerminal: true,
    ...(began !== undefined ? { terminalStarted: began } : {}),
  };
  // The chat takes the terminal's place, and the panes beside it keep their sizes.
  const applied = record(
    await lume.layout.apply({
      type: "replace",
      pane,
      content: { type: "plugin_view", plugin: lume.self.id, view: VIEWS.chat, state: state as unknown as never },
    }),
  );
  const made = record(applied["created"])["pane"];
  if (typeof made !== "string") fail("failed", "The chat's pane was not made.");
  await setRecord(pane, null);
  await setRecord(made, {
    form: "ui",
    agent: agent.id,
    cwd,
    ...(chat ? { chat } : {}),
    ...(known?.profile ? { profile: known.profile } : {}),
    ...(there ? { machine: there.machine } : {}),
  });
  await showHeader(made, "ui", true);
  await lume.layout.apply({ type: "pane_rename", pane: made, title: tabName(chat, agent.label) }).catch(() => {});
  await showPicture(made, agent.id).catch(() => {});
  offerSoon();
}

/**
 * When the agent in a terminal started, where that was seen: what its shell said it
 * started, or the terminal itself where the agent is its program. Nothing where it is
 * not known, or where the command line went on with an earlier conversation.
 */
async function agentBegan(running: TerminalAgent): Promise<number | undefined> {
  const started = startedAt.get(running.session);
  if (started) return started.resumes ? undefined : started.at;
  const entry = (await lume.sessions.list().catch(() => [])).find((one) => one.session === running.session);
  const heard = heardAt.get(running.session);
  if (entry && plain(entry.program) === running.program && heard !== undefined && heard > 0) return heard;
  return undefined;
}

/** Brings a pane to the front, in whichever tab it is. */
async function goToPane(pane: string): Promise<void> {
  await lume.layout.apply({ type: "focus", target: { type: "pane", pane } });
}

/**
 * A chat becomes the agent's own terminal, where the chat was. A chat that follows a
 * terminal's session, or whose session a terminal has, goes to that terminal instead:
 * the session is not opened a second time. The chat's other views follow the session in
 * the new terminal.
 */
async function toTerminal(instance: string, pane: string | undefined): Promise<void> {
  if (pane === undefined) fail("invalid", "Only a chat in a pane can become a terminal.");
  const followed = chats.followed(instance);
  if (followed !== undefined) {
    await goToPane(followed);
    return;
  }
  const chat = chats.of(instance);
  if (chat.agent && chat.session) {
    const other = (await terminalHolds(chat.agent.id)).find((one) => one.session === chat.session);
    if (other) {
      await goToPane(other.pane);
      return;
    }
  }
  const released = await chats.release(instance);
  let made: string;
  try {
    made = await openTerminal(released.agent, released.cwd, {
      profile: released.profile,
      chat: released.chat,
      instead: pane,
      ...(released.session ? { session: released.session } : {}),
      ...(released.machine ? { machine: released.machine } : {}),
    });
  } catch (error) {
    // The terminal did not open: the chat goes on as it was.
    await chats.restart(instance, false).catch(() => {});
    throw error;
  }
  await setRecord(pane, null);
  const session = released.session ?? (await paneRecords()).get(made)?.session;
  chats.followTerminal(released.chat, session, made, released.agent.label, instance);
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
        detail: ["Profile", defs.find((agent) => agent.id === profile.agent)?.label ?? profile.agent, profile.model ?? ""]
          .filter((part) => part !== "")
          .join(" · ")
          .slice(0, 200),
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
  await lume.ui.openView(VIEWS.settings, { place: "tab", reuse: true, title: "Coding agents" });
  return null;
});

// ---------------------------------------------------------------------------------
// What the views ask for
// ---------------------------------------------------------------------------------

/**
 * A chat is in a pane: the pane is known for it, with the agent's name and picture, and
 * has the switch and the settings in its header.
 */
async function chatShown(instance: string, pane: string | undefined): Promise<void> {
  if (pane === undefined) return;
  const chat = chats.of(instance);
  const before = (await paneRecords()).get(pane);
  const job = before?.job ?? startedFor.get(pane);
  startedFor.delete(pane);
  await setRecord(pane, {
    form: "ui",
    chat: chat.id,
    ...(job ? { job } : {}),
    ...(chat.agent ? { agent: chat.agent.id } : {}),
    ...(chat.profile ? { profile: chat.profile.id } : {}),
    ...(chat.cwd ? { cwd: chat.cwd } : {}),
  });
  await showHeader(pane, "ui", chat.agent !== null, chats.lists(chat.id));
  // Only as the agent changes: the user may have called the pane something since.
  if (chat.agent && before?.agent !== chat.agent.id) {
    lume.layout.apply({ type: "pane_rename", pane, title: chat.agent.label }).catch(() => {});
  }
  showPicture(pane, chat.agent?.id).catch(() => {});
}

lume.views.onClose((view) => {
  if (view.view !== VIEWS.chat) return;
  chats.closed(view.instance);
  // The header stays: the pane may only be out of sight for a while.
  if (view.pane !== undefined) chatViewGone(view.pane);
});

lume.views.handle(CALLS.open, async (args, from) => {
  const snapshot = await chats.open(record(args) as ChatState, from.instance);
  await chatShown(from.instance, from.pane).catch(() => {});
  return snapshot;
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

// The button in a chat's header: its view shows the agent's sessions to pick from.
lume.commands.register("sessions", async (args) => {
  const instance = await chatIn(args);
  const pane = paneArg(args);
  if (pane !== undefined) await goToPane(pane).catch(() => {});
  await lume.views.post(instance, EVENTS.sessions, {} as never);
  return null;
});

lume.views.handle(CALLS.sessions, async (args, from) => {
  const asked = record(args);
  const scope: SessionScope = asked["scope"] === "all" ? "all" : "folder";
  const cursor = typeof asked["cursor"] === "string" && asked["cursor"].length <= 4096 ? asked["cursor"] : undefined;
  return (await chats.sessions(from.instance, scope, cursor)) as unknown as never;
});

lume.views.handle(CALLS.openPast, async (args, from) => {
  const asked = record(args);
  const session = asked["session"];
  const cwd = asked["cwd"];
  const how: OpenHow = asked["how"] === "share" ? "share" : asked["how"] === "follow" ? "follow" : "load";
  if (typeof session !== "string" || typeof cwd !== "string") fail("invalid", "A session and its folder are needed.");
  return (await chats.openPast(from.instance, session, cwd, how, asked["stop"] === true)) as unknown as never;
});

lume.views.handle(CALLS.goTo, async (args) => {
  const pane = paneArg(args);
  if (pane === undefined) fail("invalid", "A pane is needed.");
  await goToPane(pane);
  return null;
});

/** How long a terminal that was closed for its session to be taken over is waited for. */
const TAKE_OVER_MS = 6_000;

// The terminal whose session a chat follows is closed, and the chat goes on with it.
lume.views.handle(CALLS.takeOver, async (_args, from) => {
  const pane = chats.followed(from.instance);
  if (pane === undefined) {
    await chats.continueHere(from.instance, true);
    return null;
  }
  const chat = chats.of(from.instance);
  const ok = await lume.ui.confirm(
    "Take the session over?",
    "The agent's terminal is closed, ending what it is doing, and the chat goes on with the session.",
    { confirm: "Take over", danger: true },
  );
  if (!ok) return null;
  await lume.layout.apply({ type: "close", pane });
  // The terminal's program is given a moment to end and write the session down.
  const until = Date.now() + TAKE_OVER_MS;
  while (Date.now() < until) {
    const still = chat.agent ? (await terminalHolds(chat.agent.id)).some((one) => one.pane === pane) : false;
    if (!still) break;
    await pause(200);
  }
  await chats.continueHere(from.instance, true);
  return null;
});

lume.views.handle(CALLS.continueHere, async (_args, from) => {
  await chats.continueHere(from.instance, false);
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
      ...(terminal.machine === undefined ? {} : { machine: terminal.machine }),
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
  await chatShown(from.instance, from.pane).catch(() => {});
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

lume.views.handle(CALLS.autoWarned, async () => {
  await lume.kv.set(AUTO_WARNED_KEY, true);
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
  await lume.ui.openView(VIEWS.settings, { place: "tab", reuse: true, title: "Coding agents" });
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

/** Tells the settings view how things stand now, if it is open. */
async function postSettings(): Promise<void> {
  if ((await lume.views.instances(VIEWS.settings).catch(() => [])).length === 0) return;
  const snapshot = await settingsSnapshot();
  await lume.views.post(VIEWS.settings, EVENTS.settings, snapshot as unknown as never).catch(() => {});
}

async function settingsChanged(): Promise<void> {
  await postSettings();
  await chats.choicesChanged();
  offerSoon();
}

lume.views.handle(CALLS.settingsSet, async (args) => {
  const sent = cleanConfig(record(args)["config"]);
  // What the configuration file added is the file's: it is not kept a second time here.
  const next = withoutFile(sent, await storedConfig(), (await fromFile()).jobs);
  stored = next;
  merged = null;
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
  looked.delete(`|${program}`);
  if (granted) await settingsChanged();
  return granted;
});

/** Asks the user, on their press, to let the plugin run the agents' programs in a distribution. */
lume.views.handle(CALLS.allowOn, async (args) => {
  const machine = record(args)["machine"];
  if (typeof machine !== "string" || !machine.startsWith("wsl:")) fail("invalid", "A distribution is named by its machine's id.");
  const allowed = await allowOn(machine);
  if (allowed) await settingsChanged();
  return allowed;
});

lume.settings.onChange(() => {
  // The profiles and jobs written in the configuration file are read again.
  merged = null;
  void settingsChanged();
});

lume.workspace.onChange(() => {
  files = null;
  void settingsChanged();
});
