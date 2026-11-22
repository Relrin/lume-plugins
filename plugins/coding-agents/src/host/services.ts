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
  readonly cwd?: string;
  /** A chat whose agent is in the middle of a turn. */
  readonly busy?: boolean;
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
}

function fail(code: string, message: string, data?: unknown): never {
  throw new lume.LumeError(code, message, data);
}

/**
 * What a new session is started with: the profile that was named, or else the one the
 * named kind of work uses, or else the named agent, or else what new sessions use. It
 * must be an agent that can be shown as a chat.
 */
export function pickStart(
  config: Config,
  workspace: string,
  found: (agent: AgentDef) => Found | undefined,
  args: StartArgs,
): { agent: AgentDef; profile: Profile | null } {
  const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
  const usable = (agent: AgentDef) => chatReady(agent, found(agent));
  let agent: AgentDef | null = null;
  let profile: Profile | null = null;
  if (args.profile !== undefined) {
    profile = profileOf(config, args.profile);
    if (!profile) fail(ERRORS.noProfile, `There is no profile called ${args.profile}.`);
    agent = agents.find((one) => one.id === profile?.agent) ?? null;
    if (!agent) fail(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
  } else if (args.job !== undefined && args.job !== "sessions") {
    const resolved = resolve(config, workspace, "ui", args.job, usable);
    if (!resolved.profile || !resolved.agent) {
      fail(ERRORS.jobOff, `No profile is chosen for ${JOB_LABELS[args.job].toLowerCase()}, so it is not done.`, { job: args.job });
    }
    agent = resolved.agent;
    profile = resolved.profile;
  } else if (args.agent !== undefined) {
    agent = agents.find((one) => one.id === args.agent) ?? null;
    if (!agent) fail(ERRORS.unknown, `There is no agent called ${args.agent}, or it is turned off.`);
  } else {
    const resolved = resolve(config, workspace, "ui", "sessions", usable);
    agent = resolved.agent;
    profile = resolved.profile;
    if (!agent) fail(ERRORS.notInstalled, "There is no agent to start: none is turned on.");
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
