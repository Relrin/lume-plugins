/**
 * The coding agents the plugin knows of, and what the user made of them: which are
 * turned on, which were added, the profiles and the defaults, for the user and for one
 * workspace over that. Nothing here calls anything.
 */

import {
  AGENT_MODES,
  type AgentDef,
  type AgentMode,
  type AgentOverride,
  type AgentState,
  type Command,
  type Config,
  type Defaults,
  type Effort,
  EFFORTS,
  type Found,
  type Job,
  JOBS,
  NOTES_MAX,
  type Profile,
  type Uses,
  type ViewKind,
  type WorkspaceConfig,
} from "../shared.ts";
import { BUILT_IN, modeFromWord } from "./catalogue.ts";

export { BUILT_IN };

/** The programs the plugin's manifest lets it run without asking the user again. */
export const GRANTED: readonly string[] = [
  ...new Set(
    BUILT_IN.flatMap((agent) => [agent.tui.program, agent.acp?.program ?? "", ...(agent.acpFallbacks ?? [])]),
  ),
].filter((name) => name !== "");

/** A program's name without its folder and its ending: `C:\x\Claude.EXE` is `claude`. */
export function plain(program: string): string {
  const name = program.replace(/\\/g, "/").split("/").pop() ?? program;
  return name.replace(/\.(exe|cmd|bat|ps1|sh|js|mjs)$/i, "").toLowerCase();
}

/** Whether a program is named as the application takes it: a name alone, never a path. */
export function validProgram(name: string): boolean {
  return /^[A-Za-z0-9._+-]{1,64}$/.test(name);
}

function withOverride(agent: AgentDef, override: AgentOverride | undefined): AgentDef {
  if (!override) return agent;
  return {
    ...agent,
    ...(override.tui ? { tui: override.tui } : {}),
    ...(override.acp !== undefined ? { acp: override.acp } : {}),
    ...(override.resume ? { resume: override.resume } : {}),
    ...(override.env ? { env: override.env } : {}),
  };
}

/** Every agent, built in and added, as the user set it up. */
export function agentsOf(config: Config): AgentDef[] {
  const built = BUILT_IN.map((agent) => withOverride(agent, config.agents[agent.id]));
  const ids = new Set(built.map((agent) => agent.id));
  const custom = config.custom.filter((agent) => !ids.has(agent.id)).map((agent) => ({ ...agent, custom: true }));
  return [...built, ...custom];
}

/** Whether an agent is turned on, for the user and then for the workspace. */
export function enabled(config: Config, workspace: string, id: string): boolean {
  const here = config.workspaces[workspace]?.enabled?.[id];
  if (here !== undefined) return here;
  return config.agents[id]?.enabled !== false;
}

/** The key a workspace's own choices are kept under: its root folder, or its name. */
export function workspaceKey(workspace: { name: string; root?: string | null }): string {
  const root = workspace.root?.trim();
  if (root) return root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return `name:${workspace.name}`;
}

/** The defaults in force in a workspace: its own, over the user's. */
export function defaultsFor(config: Config, workspace: string): Defaults {
  const own: Defaults = config.workspaces[workspace]?.defaults ?? {};
  return { ...config.defaults, ...own };
}

/** The profile each kind of work uses in a workspace: its own choices, over the user's. */
export function usesFor(config: Config, workspace: string): Uses {
  const uses: Uses = { ...config.uses, ...(config.workspaces[workspace]?.uses ?? {}) };
  // A workspace turns a kind of work off by naming no profile for it.
  for (const job of JOBS) if (uses[job] === "") delete uses[job];
  return uses;
}

/** The profile that goes by a name, or null where there is none. */
export function profileOf(config: Config, id: string | undefined): Profile | null {
  return id === undefined ? null : (config.profiles.find((one) => one.id === id) ?? null);
}

export interface Resolved {
  readonly agent: AgentDef | null;
  readonly profile: Profile | null;
  readonly view: ViewKind;
}

/**
 * What a kind of work uses in a workspace. The profile chosen for it decides, if it is
 * there and its agent is turned on and, where that is known, found on the machine.
 * Without one, a new session is with the default agent, or else the first agent that
 * can be used; any other kind of work is not done.
 */
export function resolve(
  config: Config,
  workspace: string,
  fallbackView: ViewKind,
  job: Job = "sessions",
  found?: (agent: AgentDef) => boolean,
): Resolved {
  const defaults = defaultsFor(config, workspace);
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
  const byId = (id: string | undefined) => agents.find((agent) => agent.id === id) ?? null;
  const view = defaults.view ?? fallbackView;
  const profile = config.profiles.find((one) => one.id === usesFor(config, workspace)[job]) ?? null;
  const fromProfile = profile ? byId(profile.agent) : null;
  if (profile && fromProfile && (!found || found(fromProfile))) {
    return { agent: fromProfile, profile, view: profile.view ?? view };
  }
  if (job !== "sessions") return { agent: null, profile: null, view };
  const chosen = byId(defaults.agent);
  if (chosen) return { agent: chosen, profile: null, view };
  const first = (found ? agents.find(found) : undefined) ?? agents[0] ?? null;
  return { agent: first, profile: null, view };
}

/**
 * Whether an agent can be used, from which of its programs were found: as a terminal
 * and a chat, as a terminal only, or not at all; not known where the plugin may not
 * run one of them to see.
 */
export function agentState(found: Found): AgentState {
  if (found.tui && found.acp) return "ready";
  if (found.unknown) return "unknown";
  return found.tui ? "limited" : "missing";
}

/** The arguments a terminal program is started with, to go on with a conversation or not. */
export function tuiArgs(agent: AgentDef, session: string | undefined): string[] {
  const args = [...agent.tui.args];
  if (session && agent.resume.length > 0 && /^[A-Za-z0-9._:-]{1,128}$/.test(session)) {
    args.push(...agent.resume.map((part) => part.replace("{session}", session)));
  }
  return args;
}

/** Whether an agent's terminal program can go on with a conversation by its id. */
export function canResume(agent: AgentDef): boolean {
  return agent.resume.some((part) => part.includes("{session}"));
}

/** A command as one line, for a field, and back. Arguments with spaces are quoted. */
export function commandLine(command: Command | null): string {
  if (!command) return "";
  return [command.program, ...command.args]
    .map((part) => (/[\s"]/.test(part) || part === "" ? `"${part.replace(/"/g, '\\"')}"` : part))
    .join(" ");
}

export function parseArgs(line: string): string[] {
  const parts: string[] = [];
  const pattern = /"((?:\\.|[^"\\])*)"|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(line)) !== null) {
    parts.push(match[1] !== undefined ? match[1].replace(/\\(.)/g, "$1") : (match[2] as string));
  }
  return parts;
}

export function parseCommand(line: string): Command | null {
  const [program, ...args] = parseArgs(line);
  if (program === undefined) return null;
  return { program, args };
}

function isCommand(value: unknown): value is Command {
  const command = value as Command | null;
  return (
    typeof command === "object" &&
    command !== null &&
    typeof command.program === "string" &&
    validProgram(command.program) &&
    Array.isArray(command.args) &&
    command.args.every((arg) => typeof arg === "string")
  );
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === "string") : [];
}

/** The most variables kept for one agent, and the most of one's value. */
const ENV_MAX = 32;
const ENV_VALUE_MAX = 2_000;

/**
 * The variables an agent's programs are given, from whatever was stored: names as a
 * shell takes them, and nothing if none is left.
 */
export function cleanEnv(value: unknown): Record<string, string> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const env: Record<string, string> = {};
  let kept = 0;
  for (const [name, text] of Object.entries(value)) {
    if (kept >= ENV_MAX) break;
    if (typeof text !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
    env[name] = text.slice(0, ENV_VALUE_MAX);
    kept += 1;
  }
  return kept > 0 ? env : undefined;
}

function viewKind(value: unknown): ViewKind | undefined {
  return value === "ui" || value === "terminal" ? value : undefined;
}

function defaultsOf(value: unknown): Defaults {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const view = viewKind(given["view"]);
  return {
    ...(typeof given["agent"] === "string" ? { agent: given["agent"] } : {}),
    ...(view ? { view } : {}),
  };
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** Whether a word can name a profile or an agent the user adds. */
export function validId(id: string): boolean {
  return ID.test(id);
}

/**
 * The profiles kinds of work use, from whatever was stored. `orNone` keeps a kind that
 * names no profile, which is how a workspace turns one off. Defaults once named the
 * profile of new sessions themselves: `before` is such defaults, read where the kind
 * is not set.
 */
function usesOf(value: unknown, orNone: boolean, before?: unknown): Uses {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const uses: Uses = {};
  for (const job of JOBS) {
    const id = given[job];
    if (typeof id === "string" && (ID.test(id) || (orNone && id === ""))) uses[job] = id;
  }
  const old = (typeof before === "object" && before !== null ? before : {}) as Record<string, unknown>;
  if (uses.sessions === undefined && typeof old["profile"] === "string" && ID.test(old["profile"])) {
    uses.sessions = old["profile"];
  }
  return uses;
}

/**
 * A profile from whatever was stored, sent or written in the configuration file, or
 * nothing where it has no agent or no usable name. `slug` names one that is kept under
 * its name, as the file keeps them. What is not what it should be is left out.
 */
export function cleanProfile(value: unknown, slug?: string): Profile | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const profile = value as Record<string, unknown>;
  const id = slug ?? profile["id"];
  const agent = profile["agent"];
  if (typeof id !== "string" || !ID.test(id) || typeof agent !== "string" || agent === "") return null;
  const named = typeof profile["name"] === "string" ? profile["name"].trim() : "";
  // One written in the file may go by its slug alone.
  if (named === "" && slug === undefined) return null;
  const text = (key: string, max: number, pattern?: RegExp): string | undefined => {
    const given = profile[key];
    return typeof given === "string" && given !== "" && given.length <= max && (!pattern || pattern.test(given))
      ? given
      : undefined;
  };
  const provider = text("provider", 40, /^[a-z0-9][a-z0-9-]*$/);
  const model = text("model", 200);
  const effort = EFFORTS.find((one) => one === profile["effort"]) as Effort | undefined;
  const word = profile["mode"];
  const mode: AgentMode | undefined =
    AGENT_MODES.find((one) => one === word) ?? (typeof word === "string" ? modeFromWord(agent, word) : undefined);
  const view = viewKind(profile["view"]);
  const notes = typeof profile["notes"] === "string" ? profile["notes"] : profile["instructions"];
  return {
    id,
    name: (named === "" ? id : named).slice(0, 60),
    agent,
    ...(provider ? { provider } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(mode ? { mode } : {}),
    ...(view ? { view } : {}),
    ...(typeof notes === "string" && notes !== "" ? { notes: notes.slice(0, NOTES_MAX) } : {}),
  };
}

/** What the configuration file adds to what the user set up in the plugin's own view. */
export interface FromFile {
  readonly config: Config;
  /** The kinds of work whose profile the file names. */
  readonly jobs: readonly Job[];
  /** What is wrong with what the file says, each as a line to show. */
  readonly problems: readonly string[];
}

/**
 * The configuration with the profiles and jobs of the configuration file laid over it.
 * A profile of the file takes the place of one of the same name, and is marked as the
 * file's. A job the file names uses the profile it names.
 */
export function withFile(config: Config, profiles: unknown, jobs: unknown): FromFile {
  const problems: string[] = [];
  const table = (value: unknown): Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const agents = agentsOf(config);
  const written: Profile[] = [];
  for (const [slug, raw] of Object.entries(table(profiles))) {
    if (!ID.test(slug)) {
      problems.push(`profiles.${slug}: a profile is named in lower-case letters, digits and hyphens, 40 at most.`);
      continue;
    }
    const profile = cleanProfile(raw, slug);
    if (!profile) {
      problems.push(`profiles.${slug}: it needs an agent.`);
      continue;
    }
    const given = table(raw);
    if (!agents.some((agent) => agent.id === profile.agent)) {
      problems.push(`profiles.${slug}: there is no agent called ${profile.agent}.`);
    }
    for (const [key, allowed] of [
      ["effort", EFFORTS.join(", ")],
      ["mode", AGENT_MODES.join(", ")],
      ["view", "ui, terminal"],
    ] as const) {
      if (given[key] !== undefined && profile[key] === undefined) {
        problems.push(`profiles.${slug}.${key}: it is one of ${allowed}.`);
      }
    }
    written.push({ ...profile, fromFile: true });
  }
  const all = [...written, ...config.profiles.filter((one) => !written.some((other) => other.id === one.id))];
  const uses: Uses = { ...config.uses };
  const named: Job[] = [];
  for (const [key, id] of Object.entries(table(jobs))) {
    const job = JOBS.find((one) => one === key);
    if (!job) {
      problems.push(`jobs.${key}: the kinds of work are ${JOBS.join(", ")}.`);
    } else if (typeof id !== "string" || (id !== "" && !all.some((one) => one.id === id))) {
      problems.push(`jobs.${key}: there is no profile called ${String(id)}.`);
    } else {
      if (id === "") delete uses[job];
      else uses[job] = id;
      named.push(job);
    }
  }
  return { config: { ...config, profiles: all, uses }, jobs: named, problems };
}

/**
 * What is kept of a configuration a view sent: nothing of what the file added. The
 * profiles of the file are the file's to keep, and a job the file names keeps what the
 * user had chosen for it before, for when the file names it no more.
 */
export function withoutFile(sent: Config, kept: Config, jobs: readonly Job[]): Config {
  const uses: Uses = { ...sent.uses };
  for (const job of jobs) {
    const before = kept.uses[job];
    if (before === undefined) delete uses[job];
    else uses[job] = before;
  }
  return { ...sent, uses };
}

/**
 * A configuration as it is kept, from whatever was stored or sent: everything that is
 * not what it should be is left out, so that what is read back can be trusted.
 */
export function cleanConfig(value: unknown): Config {
  const given = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  const agents: Record<string, AgentOverride> = {};
  for (const [id, raw] of Object.entries((given["agents"] as Record<string, unknown> | undefined) ?? {})) {
    if (!BUILT_IN.some((agent) => agent.id === id) || typeof raw !== "object" || raw === null) continue;
    const override = raw as Record<string, unknown>;
    const env = cleanEnv(override["env"]);
    agents[id] = {
      ...(env ? { env } : {}),
      ...(typeof override["enabled"] === "boolean" ? { enabled: override["enabled"] } : {}),
      ...(isCommand(override["tui"]) ? { tui: override["tui"] } : {}),
      ...(override["acp"] === null ? { acp: null } : isCommand(override["acp"]) ? { acp: override["acp"] } : {}),
      ...(Array.isArray(override["resume"]) ? { resume: strings(override["resume"]) } : {}),
    };
  }
  const custom: AgentDef[] = [];
  for (const raw of Array.isArray(given["custom"]) ? given["custom"] : []) {
    const agent = raw as Record<string, unknown> | null;
    if (typeof agent !== "object" || agent === null) continue;
    const id = agent["id"];
    if (typeof id !== "string" || !ID.test(id) || BUILT_IN.some((one) => one.id === id)) continue;
    if (custom.some((one) => one.id === id) || !isCommand(agent["tui"])) continue;
    const env = cleanEnv(agent["env"]);
    custom.push({
      ...(env ? { env } : {}),
      id,
      label: typeof agent["label"] === "string" && agent["label"].trim() !== "" ? agent["label"].slice(0, 60) : id,
      tui: agent["tui"],
      acp: isCommand(agent["acp"]) ? agent["acp"] : null,
      resume: strings(agent["resume"]),
      custom: true,
    });
  }
  const profiles: Profile[] = [];
  for (const raw of Array.isArray(given["profiles"]) ? given["profiles"] : []) {
    // One the configuration file added is the file's to keep.
    if ((raw as { fromFile?: unknown } | null)?.fromFile === true) continue;
    const profile = cleanProfile(raw);
    if (profile && !profiles.some((one) => one.id === profile.id)) profiles.push(profile);
  }
  const workspaces: Record<string, WorkspaceConfig> = {};
  for (const [key, raw] of Object.entries((given["workspaces"] as Record<string, unknown> | undefined) ?? {})) {
    if (typeof raw !== "object" || raw === null) continue;
    const workspace = raw as Record<string, unknown>;
    const on: Record<string, boolean> = {};
    for (const [id, value] of Object.entries((workspace["enabled"] as Record<string, unknown> | undefined) ?? {})) {
      if (typeof value === "boolean") on[id] = value;
    }
    const defaults = defaultsOf(workspace["defaults"]);
    const uses = usesOf(workspace["uses"], true, workspace["defaults"]);
    if (Object.keys(defaults).length === 0 && Object.keys(on).length === 0 && Object.keys(uses).length === 0) continue;
    workspaces[key] = {
      ...(Object.keys(defaults).length > 0 ? { defaults } : {}),
      ...(Object.keys(on).length > 0 ? { enabled: on } : {}),
      ...(Object.keys(uses).length > 0 ? { uses } : {}),
    };
  }
  return {
    agents,
    custom,
    profiles,
    defaults: defaultsOf(given["defaults"]),
    uses: usesOf(given["uses"], false, given["defaults"]),
    workspaces,
  };
}
