/**
 * What an agent is started with for a profile: the arguments and the variables of its
 * terminal program, and of the program that speaks the protocol for it, in the agent's
 * own words. Whatever of the profile the agent has no word for is left out and named,
 * so that the user can be told; it never stops the agent from starting.
 *
 * Nothing here calls anything.
 */

import {
  AGENT_MODES,
  type AgentDef,
  type AgentMode,
  type Command,
  type Effort,
  EFFORT_LABELS,
  EFFORTS,
  MODE_LABELS,
  type Model,
  type Profile,
  type ProfileLists,
} from "../shared.ts";
import { tuiArgs } from "./agents.ts";
import { catalogueOf, effortIds, modeIds } from "./catalogue.ts";

/** A part of a profile, as the user is told of it. */
export type Part = "provider" | "model" | "mode" | "effort" | "instructions";

/** A part of a profile that was left out, and why, in a few words. */
export interface Skipped {
  readonly part: Part;
  /** What the profile set it to, as it is shown. */
  readonly value: string;
  readonly why: string;
}

export interface Launch {
  readonly args: string[];
  readonly env: Record<string, string>;
  readonly skipped: Skipped[];
}

/**
 * Whether an argument can be given to a batch file on Windows, where the application
 * refuses one that is empty or holds a space or a character `cmd` reads as its own.
 */
export function batchSafe(arg: string): boolean {
  return arg !== "" && !/[\s"&|<>^%!()]/.test(arg);
}

/** Whether a folder is one of Windows', where an agent's program may be a batch file. */
export function onWindows(cwd: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(cwd) || cwd.startsWith("\\\\");
}

function shown(part: Part, profile: Profile): string {
  if (part === "mode") return profile.mode ? MODE_LABELS[profile.mode] : "";
  if (part === "effort") return profile.effort ? EFFORT_LABELS[profile.effort] : "";
  if (part === "instructions") return "";
  return profile[part] ?? "";
}

const NO_WORD = "the agent has no setting for it that is known";

/** The variables a profile's provider adds, under the agent's own, which win. */
function envOf(agent: AgentDef, profile: Profile | null): Record<string, string> {
  const applied = profile?.provider ? catalogueOf(agent.id)?.apply[profile.provider] : undefined;
  return { ...(applied?.env ?? {}), ...(agent.env ?? {}) };
}

/** Whether the agent can be told of the profile's provider at all. */
function providerSkipped(agent: AgentDef, profile: Profile): Skipped[] {
  if (!profile.provider || catalogueOf(agent.id)?.apply[profile.provider] !== undefined) return [];
  return [{ part: "provider", value: profile.provider, why: NO_WORD }];
}

/** The arguments the user gave a terminal program that already say which session it opens. */
const SESSION_FLAGS = new Set(["-c", "--continue", "-r", "--resume", "--session", "--session-id", "--fork-session"]);

/**
 * The id a new session of an agent's terminal is begun under, where the agent can be
 * given one: a random UUID, as the agents take. Nothing where it cannot.
 */
export function freshSession(agent: AgentDef): string | undefined {
  if (catalogueOf(agent.id)?.newId === undefined) return undefined;
  if (agent.tui.args.some((arg) => SESSION_FLAGS.has(arg.split("=")[0] ?? arg))) return undefined;
  const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
  hex[12] = "4";
  hex[16] = (8 + Math.floor(Math.random() * 4)).toString(16);
  const text = hex.join("");
  return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
}

/**
 * The arguments and variables of an agent's terminal program for a profile, going on
 * with a conversation or not. With `batch`, an argument the profile adds that a batch
 * file cannot be given is left out, with the rest of its flag. `fresh` is the id a new
 * session is begun under, from `freshSession`, where it is not going on with one.
 */
export function terminalLaunch(
  agent: AgentDef,
  profile: Profile | null,
  session: string | undefined,
  batch: boolean,
  fresh?: string,
): Launch {
  const args = [...agent.tui.args];
  const skipped: Skipped[] = [];
  if (profile) {
    const known = catalogueOf(agent.id);
    const flags = known?.flags ?? {};
    const add = (part: Part, group: readonly string[] | undefined, value?: string) => {
      if (group === undefined) {
        skipped.push({ part, value: shown(part, profile), why: NO_WORD });
        return;
      }
      const filled = group.map((one) => (value === undefined ? one : one.replace("{value}", value)));
      if (batch && !filled.every(batchSafe)) {
        skipped.push({ part, value: shown(part, profile), why: "it cannot be written as an argument here" });
        return;
      }
      args.push(...filled);
    };
    skipped.push(...providerSkipped(agent, profile));
    if (profile.provider) add("provider", known?.apply[profile.provider]?.tuiArgs ?? []);
    // The model an agent uses unasked is asked for by asking for nothing.
    if (profile.model && profile.model !== "default") add("model", flags.model, profile.model);
    if (profile.mode) add("mode", flags.mode?.[profile.mode]);
    if (profile.effort) add("effort", flags.effort?.[profile.effort]);
    if (profile.notes) {
      skipped.push({ part: "instructions", value: "", why: "a terminal is given none; they go with a chat's first message" });
    }
  }
  // Going on with a conversation comes last: for some agents it is a command of its own.
  args.push(...tuiArgs({ ...agent, tui: { program: agent.tui.program, args: [] } }, session));
  const newId = catalogueOf(agent.id)?.newId;
  if (!session && fresh !== undefined && newId !== undefined && /^[A-Za-z0-9-]{1,64}$/.test(fresh)) {
    args.push(...newId.map((part) => part.replace("{session}", fresh)));
  }
  return { args, env: envOf(agent, profile), skipped: dedupe(skipped) };
}

/** The program that speaks the protocol for an agent, as a profile has it started. */
export function chatLaunch(agent: AgentDef, profile: Profile | null): { command: Command | null; env: Record<string, string>; skipped: Skipped[] } {
  const acp = agent.acp;
  const applied = profile?.provider ? catalogueOf(agent.id)?.apply[profile.provider] : undefined;
  return {
    command: acp ? { program: acp.program, args: [...acp.args, ...(applied?.acpArgs ?? [])] } : null,
    env: envOf(agent, profile),
    skipped: profile ? providerSkipped(agent, profile) : [],
  };
}

function dedupe(skipped: Skipped[]): Skipped[] {
  return skipped.filter((one, index) => skipped.findIndex((other) => other.part === one.part) === index);
}

/** What a running agent offers a chat: the ids of its models, modes and efforts. */
export interface Offered {
  readonly models: readonly string[];
  readonly modes: readonly string[];
  readonly efforts: readonly string[];
}

/** What a chat sets on its agent for a profile, each by the agent's own id. */
export interface ChatSettings {
  readonly model?: string;
  readonly mode?: string;
  readonly effort?: string;
  readonly skipped: Skipped[];
}

/**
 * What of a profile a running agent takes: its model if the agent offers it, and its
 * mode and effort by the first of the agent's words for them that it offers.
 */
export function chatSettings(agent: AgentDef, profile: Profile, offered: Offered): ChatSettings {
  const skipped: Skipped[] = [];
  const first = (ids: readonly string[], among: readonly string[]) => ids.find((id) => among.includes(id));
  let model: string | undefined;
  if (profile.model) {
    if (offered.models.includes(profile.model)) model = profile.model;
    else skipped.push({ part: "model", value: profile.model, why: "the agent does not offer it now" });
  }
  const pick = (part: "mode" | "effort", ids: readonly string[], among: readonly string[]): string | undefined => {
    const found = first(ids, among);
    if (found === undefined) {
      skipped.push({
        part,
        value: shown(part, profile),
        why: ids.length === 0 ? NO_WORD : among.length === 0 ? "the agent offers no such choice" : "the agent does not offer it now",
      });
    }
    return found;
  };
  const mode = profile.mode ? pick("mode", modeIds(agent.id, profile.mode as AgentMode), offered.modes) : undefined;
  const effort = profile.effort ? pick("effort", effortIds(agent.id, profile.effort as Effort), offered.efforts) : undefined;
  return {
    ...(model !== undefined ? { model } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(effort !== undefined ? { effort } : {}),
    skipped,
  };
}

const PART_WORDS: Readonly<Record<Part, string>> = {
  provider: "provider",
  model: "model",
  mode: "mode",
  effort: "effort",
  instructions: "instructions",
};

/** What was left out of a profile, as one sentence; nothing where nothing was. */
export function skippedNote(profile: Profile, skipped: readonly Skipped[]): string | undefined {
  if (skipped.length === 0) return undefined;
  const parts = skipped.map((one) => `its ${PART_WORDS[one.part]}${one.value ? ` (${one.value})` : ""}: ${one.why}`);
  return `Not applied from the profile ${profile.name}: ${parts.join("; ")}.`;
}

/** What each agent last said it offers, by `<agent>|<provider>`, and when. */
export type Offers = Readonly<
  Record<
    string,
    {
      readonly at: number;
      readonly models: readonly Model[];
      readonly modes: readonly string[];
      readonly efforts: readonly string[];
    }
  >
>;

/** The most models that are kept of what one agent offers. */
export const OFFER_MODELS_MAX = 600;

/**
 * What a profile can be set to, for each agent and each of its providers, by
 * `<agent>|<provider>`: the models the agent last offered, or else the ones known
 * beforehand, and the efforts and modes the agent has a word for.
 */
export function profileLists(agents: readonly AgentDef[], offers: Offers): Record<string, ProfileLists> {
  const lists: Record<string, ProfileLists> = {};
  for (const agent of agents) {
    const known = catalogueOf(agent.id);
    const providers = known?.providers ?? [];
    const efforts = EFFORTS.filter(
      (effort) => effortIds(agent.id, effort).length > 0 || known?.flags.effort?.[effort] !== undefined,
    );
    const modes = AGENT_MODES.filter(
      (mode) => modeIds(agent.id, mode).length > 0 || known?.flags.mode?.[mode] !== undefined,
    );
    // An agent that names the provider with the model offers every provider's at once.
    const newest = Object.entries(offers)
      .filter(([key]) => key.startsWith(`${agent.id}|`))
      .sort(([, one], [, other]) => other.at - one.at)[0]?.[1];
    for (const provider of ["", ...providers]) {
      // No provider is the first one: what the agent uses unasked.
      const same = provider === "" ? providers[0] : provider === providers[0] ? "" : undefined;
      const cached =
        offers[`${agent.id}|${provider}`] ??
        (same !== undefined ? offers[`${agent.id}|${same}`] : undefined) ??
        (known?.providerInModel ? newest : undefined);
      let models: readonly Model[] = cached?.models ?? known?.models[provider === "" ? (providers[0] ?? "") : provider] ?? [];
      if (known?.providerInModel && provider !== "") {
        models = models.filter((model) => model.id.startsWith(`${provider}/`));
      }
      lists[`${agent.id}|${provider}`] = {
        models,
        efforts,
        modes,
        ...(cached ? { at: cached.at } : {}),
      };
    }
  }
  return lists;
}
