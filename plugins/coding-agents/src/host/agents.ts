/**
 * The coding agents the plugin knows of, and what the user made of them: which are
 * turned on, which were added, the profiles and the defaults, for the user and for one
 * workspace over that. Nothing here calls anything.
 */

import type {
  AgentDef,
  AgentOverride,
  Command,
  Config,
  Defaults,
  Profile,
  ViewKind,
  WorkspaceConfig,
} from "../shared.ts";

/**
 * The agents built in. An agent's terminal program is what the user installed; the
 * program that speaks the protocol is either the same one with an argument, or a small
 * program installed beside it. All of it can be changed in the settings.
 */
export const BUILT_IN: readonly AgentDef[] = [
  {
    id: "claude",
    label: "Claude Code",
    tui: { program: "claude", args: [] },
    acp: { program: "claude-agent-acp", args: [] },
    acpFallbacks: ["claude-code-acp"],
    resume: ["--resume", "{session}"],
    install: "npm install -g @agentclientprotocol/claude-agent-acp",
  },
  {
    id: "codex",
    label: "Codex",
    tui: { program: "codex", args: [] },
    acp: { program: "codex-acp", args: [] },
    resume: ["resume", "{session}"],
    install: "npm install -g @agentclientprotocol/codex-acp",
  },
  {
    id: "pi",
    label: "Pi",
    tui: { program: "pi", args: [] },
    acp: { program: "pi-acp", args: [] },
    resume: ["--session", "{session}"],
    install: "npm install -g pi-acp",
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    tui: { program: "gemini", args: [] },
    acp: { program: "gemini", args: ["--acp"] },
    resume: ["--resume", "{session}"],
  },
  {
    id: "opencode",
    label: "OpenCode",
    tui: { program: "opencode", args: [] },
    acp: { program: "opencode", args: ["acp"] },
    resume: ["--session", "{session}"],
  },
  {
    id: "antigravity",
    label: "Antigravity",
    tui: { program: "agy", args: [] },
    acp: { program: "agy", args: ["acp"] },
    resume: [],
  },
  {
    id: "copilot",
    label: "GitHub Copilot",
    tui: { program: "copilot", args: [] },
    acp: { program: "copilot", args: ["--acp"] },
    resume: ["--resume", "{session}"],
  },
  {
    id: "cursor",
    label: "Cursor",
    tui: { program: "cursor-agent", args: [] },
    acp: { program: "cursor-agent", args: ["acp"] },
    resume: ["--resume", "{session}"],
  },
  {
    id: "goose",
    label: "Goose",
    tui: { program: "goose", args: ["session"] },
    acp: { program: "goose", args: ["acp"] },
    resume: [],
  },
  {
    id: "qwen",
    label: "Qwen Code",
    tui: { program: "qwen", args: [] },
    acp: { program: "qwen", args: ["--acp"] },
    resume: [],
  },
];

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

export interface Resolved {
  readonly agent: AgentDef | null;
  readonly profile: Profile | null;
  readonly view: ViewKind;
}

/**
 * What a new conversation uses in a workspace. A profile, if one is the default and its
 * agent can be used, decides the agent; else the default agent; else the first agent
 * that is turned on and, where that is known, found on the machine.
 */
export function resolve(
  config: Config,
  workspace: string,
  fallbackView: ViewKind,
  found?: (agent: AgentDef) => boolean,
): Resolved {
  const defaults = defaultsFor(config, workspace);
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
  const byId = (id: string | undefined) => agents.find((agent) => agent.id === id) ?? null;
  const profile = config.profiles.find((one) => one.id === defaults.profile) ?? null;
  const fromProfile = profile ? byId(profile.agent) : null;
  if (profile && fromProfile) {
    return { agent: fromProfile, profile, view: profile.view ?? defaults.view ?? fallbackView };
  }
  const chosen = byId(defaults.agent);
  const view = defaults.view ?? fallbackView;
  if (chosen) return { agent: chosen, profile: null, view };
  const first = (found ? agents.find(found) : undefined) ?? agents[0] ?? null;
  return { agent: first, profile: null, view };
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
    ...(typeof given["profile"] === "string" ? { profile: given["profile"] } : {}),
    ...(view ? { view } : {}),
  };
}

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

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
    const profile = raw as Record<string, unknown> | null;
    if (typeof profile !== "object" || profile === null) continue;
    const { id, name, agent } = profile;
    if (typeof id !== "string" || !ID.test(id) || profiles.some((one) => one.id === id)) continue;
    if (typeof name !== "string" || name.trim() === "" || typeof agent !== "string") continue;
    const view = viewKind(profile["view"]);
    profiles.push({
      id,
      name: name.slice(0, 60),
      agent,
      ...(typeof profile["model"] === "string" && profile["model"] !== "" ? { model: profile["model"] } : {}),
      ...(typeof profile["mode"] === "string" && profile["mode"] !== "" ? { mode: profile["mode"] } : {}),
      ...(view ? { view } : {}),
      ...(typeof profile["notes"] === "string" && profile["notes"] !== ""
        ? { notes: profile["notes"].slice(0, 500) }
        : {}),
    });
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
    if (Object.keys(defaults).length === 0 && Object.keys(on).length === 0) continue;
    workspaces[key] = {
      ...(Object.keys(defaults).length > 0 ? { defaults } : {}),
      ...(Object.keys(on).length > 0 ? { enabled: on } : {}),
    };
  }
  return { agents, custom, profiles, defaults: defaultsOf(given["defaults"]), workspaces };
}
