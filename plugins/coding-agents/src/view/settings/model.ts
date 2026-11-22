/**
 * What the settings page works out, apart from drawing it: names and their mistakes,
 * the text a profile is run with from outside, which jobs use a profile, how the agents
 * are grouped, and what a new session comes to.
 */

import { agentsOf, commandLine, parseCommand, resolve, validProgram } from "../../host/agents.ts";
import {
  type AgentMode,
  type AgentRow,
  type Command,
  type Config,
  type Effort,
  type Job,
  JOBS,
  type Profile,
  type SettingsSnapshot,
  type Uses,
  type ViewKind,
} from "../../shared.ts";

export type Scope = "user" | "workspace";

/** The verbs the plugin adds to the command line that take a profile. */
export const RUN_VERB = "agent run";

/** What each effort is for, in a line. */
export const EFFORT_NOTES: Readonly<Record<Effort, string>> = {
  low: "Answers straight away. For small, clear tasks.",
  medium: "Thinks a little first. A good default.",
  high: "Thinks longer before acting. Better for reviews and tricky bugs.",
  max: "Thinks as long as it needs. Slowest and most expensive.",
};

/** What each job is, in a line under its name. */
export const JOB_NOTES: Readonly<Record<Job, string>> = {
  sessions: "Default for new agent tabs",
  review: "Reviews a diff or a pull request",
  commit: "Writes the message from staged changes",
  pr: "Drafts the description when you open a PR",
};

/** A name as an id: lower case, digits and dashes, and not one that is taken. */
export function slugOf(name: string, taken: readonly string[], fallback = "profile"): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30)
      .replace(/-+$/, "") || fallback;
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

/** What is wrong with a profile's name, or nothing: `own` is the profile being named. */
export function nameProblem(name: string, profiles: readonly Profile[], own: string | null): string | null {
  const wanted = name.trim();
  if (wanted === "") return "Give the profile a name";
  const same = profiles.find((one) => one.id !== own && one.name.trim().toLowerCase() === wanted.toLowerCase());
  return same ? `There's already a profile called “${same.name}”` : null;
}

/** A command as it was typed: what it is, or what is wrong with it. */
export function readCommand(
  text: string,
  optional: boolean,
): { readonly command: Command | null; readonly problem: string | null } {
  const command = parseCommand(text);
  if (command === null) {
    return optional ? { command: null, problem: null } : { command: null, problem: "Name the program to run" };
  }
  if (!validProgram(command.program)) {
    return {
      command: null,
      problem: `“${command.program}” is not a program's name: letters, digits, dots, dashes and underscores, with no folder`,
    };
  }
  return { command, problem: null };
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** How many variables an agent is given at most, and how long a value may be. */
export const ENV_MAX = 32;
export const ENV_VALUE_MAX = 2000;

/** What is wrong with the name of a variable among the others, or nothing. */
export function envProblem(name: string, others: readonly string[]): string | null {
  if (name === "") return "Name the variable";
  if (!ENV_NAME.test(name)) return "Letters, digits and underscores, not starting with a digit";
  if (others.includes(name)) return `${name} is set twice`;
  return null;
}

/** Rows of names and values as the variables an agent is given: the good ones. */
export function envOf(rows: readonly (readonly [string, string])[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of rows) {
    if (ENV_NAME.test(name) && !(name in env) && Object.keys(env).length < ENV_MAX) {
      env[name] = value.slice(0, ENV_VALUE_MAX);
    }
  }
  return env;
}

/** A piece of what a profile is run with, and what it is drawn as. */
export interface Token {
  readonly text: string;
  readonly kind?: "comment" | "key" | "string" | "head";
}

/** A string as config.toml takes it on one line. */
function tomlString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Several lines as config.toml takes them. */
function tomlText(text: string): string {
  if (!text.includes("\n")) return tomlString(text);
  return `"""\n${text.replace(/\\/g, "\\\\").replace(/"""/g, '""\\"')}"""`;
}

/**
 * A profile as a table of the user's config.toml, under the id the plugin is installed
 * by: what is pasted there is the same profile, read from the file.
 */
export function tomlOf(install: string, profile: Profile): Token[] {
  const lines: [string, string][] = [];
  const say = (key: string, value: string | undefined, long = false) => {
    if (value !== undefined && value !== "") lines.push([key, long ? tomlText(value) : tomlString(value)]);
  };
  say("name", profile.name);
  say("agent", profile.agent);
  say("provider", profile.provider);
  say("model", profile.model);
  say("effort", profile.effort);
  say("mode", profile.mode);
  say("view", profile.view);
  say("notes", profile.notes, true);
  const width = Math.max(...lines.map(([key]) => key.length));
  const tokens: Token[] = [{ text: `[plugins.${tomlString(install)}.profiles.${profile.id}]\n`, kind: "head" }];
  for (const [key, value] of lines) {
    tokens.push({ text: key.padEnd(width), kind: "key" }, { text: " = " }, { text: value, kind: "string" }, { text: "\n" });
  }
  return tokens;
}

/** A profile as it is run from a command line. */
export function cliOf(profile: Profile): Token[] {
  return [
    { text: "# Run it once, and read what it says\n", kind: "comment" },
    { text: "lume agent run", kind: "key" },
    { text: ` --profile ${profile.id} ` },
    { text: '"Review the last 3 commits"', kind: "string" },
    { text: "\n" },
  ];
}

/** Tokens as the text that is copied. */
export function textOf(tokens: readonly Token[]): string {
  return tokens.map((token) => token.text).join("");
}

/** The jobs that use a profile, in the order they are shown. */
export function jobsUsing(uses: Uses, profile: string): Job[] {
  return JOBS.filter((job) => uses[job] === profile);
}

/**
 * The jobs' profiles once a profile is used for just `wanted` of them: it takes those,
 * and lets go of the others it had. A job the file decides is left as it is.
 */
export function withJobs(uses: Uses, profile: string, wanted: readonly Job[], fixed: readonly Job[] = []): Uses {
  const next: Record<string, string> = { ...uses };
  for (const job of JOBS) {
    if (fixed.includes(job)) continue;
    if (wanted.includes(job)) next[job] = profile;
    else if (next[job] === profile) delete next[job];
  }
  return next;
}

/** A configuration without a profile: it is gone from the list, and from every job. */
export function withoutProfile(config: Config, id: string): Config {
  const drop = (uses: Uses | undefined): Uses => {
    const next: Record<string, string> = { ...(uses ?? {}) };
    for (const job of JOBS) if (next[job] === id) delete next[job];
    return next;
  };
  return {
    ...config,
    profiles: config.profiles.filter((one) => one.id !== id),
    uses: drop(config.uses),
    workspaces: Object.fromEntries(
      Object.entries(config.workspaces).map(([key, own]) => [key, own.uses ? { ...own, uses: drop(own.uses) } : own]),
    ),
  };
}

/** The agents by what can be done with them. */
export interface Groups {
  readonly ready: readonly AgentRow[];
  /** Found, with nothing to speak for them in a chat. */
  readonly limited: readonly AgentRow[];
  /** Not looked for: the plugin may not run their programs. */
  readonly unknown: readonly AgentRow[];
  readonly missing: readonly AgentRow[];
}

export function groupsOf(rows: readonly AgentRow[]): Groups {
  const of = (state: AgentRow["state"]) => rows.filter((row) => row.state === state);
  return { ready: of("ready"), limited: of("limited"), unknown: of("unknown"), missing: of("missing") };
}

/** What looking again found, in words: how many agents, and what is different. */
export function lookedText(before: readonly AgentRow[], after: readonly AgentRow[]): string {
  const said: Record<AgentRow["state"], string> = {
    ready: "is ready",
    limited: "is terminal only",
    unknown: "was not looked for",
    missing: "is not installed",
  };
  const changes = after.flatMap((row) => {
    const was = before.find((one) => one.agent.id === row.agent.id);
    return was !== undefined && was.state !== row.state ? [`${row.agent.label} ${said[row.state]}`] : [];
  });
  const count = `Checked ${after.length} ${after.length === 1 ? "agent" : "agents"}`;
  return `${count} · ${changes.length === 0 ? "nothing changed" : changes.join(", ")}`;
}

/** What a new session comes to: the agent, its model where a profile names one, and how it is shown. */
export interface Outcome {
  readonly agent: AgentRow | null;
  readonly profile: Profile | null;
  readonly model?: string;
  readonly view: ViewKind;
}

/**
 * What a new session is in a scope: for the user, with no workspace's choices over
 * theirs; for the workspace, with its own. An agent that is found as a terminal only is
 * opened as one, whatever was asked.
 */
export function outcomeOf(snapshot: SettingsSnapshot, scope: Scope): Outcome {
  const { config, agents } = snapshot;
  const usable = (id: string) => {
    const row = agents.find((one) => one.agent.id === id);
    return row !== undefined && (row.found.acp || row.found.tui);
  };
  // No workspace goes by an empty key: the user's choices alone.
  const key = scope === "workspace" ? snapshot.workspace.key : "";
  const found = resolve(config, key, snapshot.fallbackView, "sessions", (agent) => usable(agent.id));
  const row = agents.find((one) => one.agent.id === found.agent?.id) ?? null;
  const lists = found.profile ? snapshot.lists[`${found.profile.agent}|${found.profile.provider ?? ""}`] : undefined;
  const model = found.profile?.model;
  const named = model === undefined ? undefined : (lists?.models.find((one) => one.id === model)?.name ?? model);
  return {
    agent: row,
    profile: found.profile,
    ...(named !== undefined ? { model: named } : {}),
    view: row?.state === "limited" ? "terminal" : found.view,
  };
}

/** The parts of a profile its agent has no setting for, by what they are called. */
export function notApplied(
  profile: { readonly effort?: Effort | undefined; readonly mode?: AgentMode | undefined },
  lists: { readonly efforts: readonly Effort[]; readonly modes: readonly AgentMode[] } | undefined,
): { readonly effort: boolean; readonly mode: boolean } {
  return {
    effort: profile.effort !== undefined && !(lists?.efforts ?? []).includes(profile.effort),
    mode: profile.mode !== undefined && !(lists?.modes ?? []).includes(profile.mode),
  };
}

/** Every agent's id, as the configuration has them: none of them may be taken twice. */
export function agentIds(config: Config): string[] {
  return agentsOf(config).map((agent) => agent.id);
}

/** An agent's resume arguments as one line. */
export function resumeLine(resume: readonly string[]): string {
  return commandLine({ program: "", args: resume })
    .trim()
    .replace(/^""\s?/, "");
}
