/**
 * What other plugins are told they can address: the agent sessions that are open, what
 * a new one can be started with, and the profile each kind of work uses. Nothing here
 * calls anything: the plugin's code gathers what is open and asks these to shape it.
 */

import { type AgentDef, type Config, ERRORS, type Found, type Job, JOB_LABELS, type Profile } from "../shared.ts";
import { agentsOf, enabled, profileOf, resolve, usesFor } from "./agents.ts";

/** An agent session that is open, in a terminal or as a chat. */
export interface TargetSession {
  /** The conversation's id for a chat; the pane for a terminal. */
  readonly id: string;
  readonly pane: string;
  readonly kind: "terminal" | "chat";
  /** Which of the agents the plugin knows it is, where it is one. */
  readonly agent?: string;
  /** The agent's name, or its program's. */
  readonly label: string;
  readonly title: string;
  /** Its folder, as a path of this machine. */
  readonly cwd?: string;
  /** Where it is, if that is another machine: the machine, and the folder there. */
  readonly place?: Elsewhere;
  /** A chat whose agent is in the middle of a turn. */
  readonly busy?: boolean;
}

/**
 * Where a terminal is that is not on this machine: in WSL, over SSH or on a Rex server.
 * Its folder is a path of that machine's, and is never taken for one of this one.
 */
export interface Elsewhere {
  readonly machine: string;
  readonly label: string;
  readonly folder?: string;
}

/** Where a session is, as Lume gives it, if that is another machine. */
export function elsewhereOf(place: unknown): Elsewhere | undefined {
  const told = (typeof place === "object" && place !== null ? place : {}) as Record<string, unknown>;
  const machine = told["machine"];
  if (typeof machine !== "string" || machine === "") return undefined;
  const label = typeof told["label"] === "string" && told["label"] !== "" ? told["label"] : machine;
  const folder = told["folder"];
  return { machine, label, ...(typeof folder === "string" && folder !== "" ? { folder } : {}) };
}

/** An agent's name, with the machine it is on where that is another: "Claude Code on devbox". */
export function namedWith(label: string, place: Elsewhere | undefined): string {
  return place === undefined ? label : `${label} on ${place.label}`;
}

/**
 * Whether an agent can run where a terminal or a folder is: on this machine, and in a
 * distribution of WSL, which Lume reaches from this machine with the agent's input open.
 * Over SSH and on a Rex server it cannot.
 */
export function runsIn(place: Pick<Elsewhere, "machine"> | undefined): boolean {
  return place === undefined || place.machine.startsWith("wsl:");
}

/**
 * The program a command line runs: its first word after any `NAME=value` and the words
 * that only run what follows (`exec`, `env`, `command`, `nohup`, `time`), without its
 * folder or quotes.
 */
export function programOfLine(line: string): string | undefined {
  const words = line.trim().split(/\s+/);
  for (const word of words) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) continue;
    if (["exec", "env", "command", "nohup", "time"].includes(word)) continue;
    const name = word.replace(/^["']+|["']+$/g, "").replace(/\\/g, "/").split("/").pop() ?? "";
    return name === "" ? undefined : name;
  }
  return undefined;
}

/**
 * The failure of something that would run an agent for a terminal or a folder of a
 * machine it cannot run on. A folder there is not one here: nothing is started, and
 * nothing falls back to a folder of this machine.
 */
export function cannotRunThere(what: string, place: Pick<Elsewhere, "machine" | "label">): never {
  fail(ERRORS.elsewhere, `${what} cannot run on ${place.label}: agents run on this machine and in WSL only.`, {
    machine: place.machine,
    label: place.label,
  });
}

/**
 * The machine a caller named, as `machine` (and `label`) beside the rest of what it
 * asks: a folder there, which this plugin cannot work in.
 */
export function askedElsewhere(asked: Record<string, unknown>): Elsewhere | undefined {
  return elsewhereOf({ machine: asked["machine"], label: asked["label"] });
}

/** Something a new session can be started with: a profile, or an agent as it is. */
export interface TargetStart {
  readonly profile?: string;
  readonly agent: string;
  readonly label: string;
}

export type WorkJob = Exclude<Job, "sessions">;

export interface Targets {
  readonly sessions: readonly TargetSession[];
  readonly starts: readonly TargetStart[];
  readonly jobs: Partial<Record<WorkJob, { readonly profile: string; readonly label: string }>>;
}

const WORK_JOBS: readonly WorkJob[] = ["review", "commit", "pr"];

/** Whether an agent can be shown as a chat, from which of its programs were found. */
export function chatReady(agent: AgentDef, found: Found | undefined): boolean {
  return agent.acp !== null && (found?.acp === true || found?.unknown === true);
}

/** Whether an agent's own program can be run in a terminal, from which of its programs were found. */
export function terminalReady(found: Found | undefined): boolean {
  return found?.tui === true || found?.unknown === true;
}

/** How a new session is shown: as a chat, or in a terminal that runs the agent's own program. */
export type StartForm = "chat" | "terminal";

/** Something a new session in a folder can be, as a menu lists it: an agent there, in one of its forms. */
export interface StartChoice {
  readonly agent: string;
  /** The profile new sessions use here, where it is this agent's. */
  readonly profile?: string;
  readonly label: string;
  readonly form: StartForm;
}

/**
 * What a new session in a folder can be: each agent turned on here whose programs were
 * found on the folder's machine, as a chat where what speaks for it is there, and in a
 * terminal where its own program is. The agent new sessions use comes first, with the
 * profile chosen for them. One that may or may not be there is left out, so that no
 * choice is one that cannot open.
 */
export function choicesOf(config: Config, workspace: string, found: (agent: AgentDef) => Found | undefined): StartChoice[] {
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
  const chat = (agent: AgentDef) => agent.acp !== null && found(agent)?.acp === true;
  const terminal = (agent: AgentDef) => found(agent)?.tui === true;
  const first = resolve(config, workspace, "ui", "sessions", (agent) => chat(agent) || terminal(agent));
  const ordered = first.agent ? [first.agent, ...agents.filter((agent) => agent.id !== first.agent?.id)] : agents;
  const choices: StartChoice[] = [];
  for (const agent of ordered) {
    const profile = first.profile && first.profile.agent === agent.id ? { profile: first.profile.id } : {};
    if (chat(agent)) choices.push({ agent: agent.id, ...profile, label: agent.label, form: "chat" });
    if (terminal(agent)) choices.push({ agent: agent.id, ...profile, label: agent.label, form: "terminal" });
  }
  return choices;
}

/** What a new session can be: the profiles first, then the agents, each usable as a chat. */
export function startsOf(config: Config, workspace: string, found: (agent: AgentDef) => Found | undefined): TargetStart[] {
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id) && chatReady(agent, found(agent)));
  const profiles = config.profiles.filter((profile) => agents.some((agent) => agent.id === profile.agent));
  return [
    ...profiles.map((profile) => ({ profile: profile.id, agent: profile.agent, label: profile.name })),
    ...agents.map((agent) => ({ agent: agent.id, label: agent.label })),
  ];
}

/** The profile each kind of work uses here, where one is chosen and is there. */
export function jobsOf(config: Config, workspace: string): Targets["jobs"] {
  const uses = usesFor(config, workspace);
  const jobs: { -readonly [K in keyof Targets["jobs"]]: Targets["jobs"][K] } = {};
  for (const job of WORK_JOBS) {
    const profile = profileOf(config, uses[job]);
    if (profile && enabled(config, workspace, profile.agent)) jobs[job] = { profile: profile.id, label: profile.name };
  }
  return jobs;
}

export interface StartArgs {
  readonly profile?: string;
  readonly agent?: string;
  readonly job?: Job;
  /** In a terminal, an agent whose own program is there will do; else one that can be a chat. */
  readonly form?: StartForm;
}

function fail(code: string, message: string, data?: unknown): never {
  throw new lume.LumeError(code, message, data);
}

/**
 * What a new session is started with: the profile that was named, or else the named
 * agent, or else the one the named kind of work uses, or else what new sessions use. A
 * kind of work named with an agent only says what the session is for. It must be an
 * agent that can be shown as a chat, or for a terminal one whose own program is there.
 */
export function pickStart(
  config: Config,
  workspace: string,
  found: (agent: AgentDef) => Found | undefined,
  args: StartArgs,
): { agent: AgentDef; profile: Profile | null } {
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
  const inTerminal = args.form === "terminal";
  const usable = (agent: AgentDef) => (inTerminal ? terminalReady(found(agent)) : chatReady(agent, found(agent)));
  let agent: AgentDef | null = null;
  let profile: Profile | null = null;
  if (args.profile !== undefined) {
    profile = profileOf(config, args.profile);
    if (!profile) fail(ERRORS.noProfile, `There is no profile called ${args.profile}.`);
    agent = agents.find((one) => one.id === profile?.agent) ?? null;
    if (!agent) fail(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
  } else if (args.agent !== undefined) {
    agent = agents.find((one) => one.id === args.agent) ?? null;
    if (!agent) fail(ERRORS.unknown, `There is no agent called ${args.agent}, or it is turned off.`);
  } else if (args.job !== undefined && args.job !== "sessions") {
    const resolved = resolve(config, workspace, "ui", args.job, usable);
    if (!resolved.profile || !resolved.agent) {
      fail(ERRORS.jobOff, `No profile is chosen for ${JOB_LABELS[args.job].toLowerCase()}, so it is not done.`, { job: args.job });
    }
    agent = resolved.agent;
    profile = resolved.profile;
  } else {
    const resolved = resolve(config, workspace, "ui", "sessions", usable);
    agent = resolved.agent;
    profile = resolved.profile;
    if (!agent) fail(ERRORS.notInstalled, "There is no agent to start: none is turned on.");
  }
  if (!usable(agent) && inTerminal) {
    fail(ERRORS.notInstalled, `${agent.label} cannot be opened in a terminal here: \`${agent.tui.program}\` was not found.`);
  }
  if (!usable(agent)) {
    fail(
      ERRORS.notInstalled,
      `${agent.label} cannot be shown as a chat here: the program that speaks for it was not found.`,
      agent.install ? { install: agent.install } : undefined,
    );
  }
  return { agent, profile };
}

/** The most of a message that the question about sending it shows. */
const SHOWN_MAX = 600;

/** The start of a message, as the user is shown it before it is sent to a chat. */
export function shownText(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= SHOWN_MAX) return trimmed;
  return `${trimmed.slice(0, SHOWN_MAX)}…\n\n(${trimmed.length - SHOWN_MAX} more characters)`;
}
