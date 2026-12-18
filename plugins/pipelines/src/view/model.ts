/** What the panel's parts work out from what the plugin's code shows them. */

import type { AgentChoice, Run, RunStep, Shown, Step, StepState, Target } from "../shared.ts";

/** A step's agent and where it is, as two short pieces: "Claude Code" and "Ubuntu". */
export function whoOf(shown: Shown, step: Step, pane?: string): { agent: string; host: string } {
  const at = pane ?? (step.target.kind === "pane" ? step.target.pane : undefined);
  const open = at === undefined ? undefined : shown.agents.find((one) => one.pane === at);
  if (open) return { agent: open.label, host: open.host };
  if (step.target.kind === "start") return { agent: step.target.label, host: step.target.machineLabel ?? "This PC" };
  return { agent: "Agent", host: "closed" };
}

/** How a step stands, as the mark beside it is coloured and worded. */
export type Mark = "idle" | "live" | "ask" | "good" | "bad" | "off";

const MARKS: Readonly<Record<StepState, Mark>> = {
  waiting: "idle",
  review: "ask",
  starting: "live",
  running: "live",
  done: "good",
  failed: "bad",
  skipped: "off",
};

const WORDS: Readonly<Record<StepState, string>> = {
  waiting: "Waiting",
  review: "Handoff to read",
  starting: "Starting",
  running: "Working",
  done: "Done",
  failed: "Failed",
  skipped: "Skipped",
};

export function markOf(step: RunStep): Mark {
  return step.needs !== undefined ? "ask" : MARKS[step.state];
}

export function wordsOf(step: RunStep): string {
  if (step.needs === "answer") return "Needs your answer";
  if (step.needs === "note") return "Owes its note";
  return WORDS[step.state];
}

/** How long ago something was, in a word or two. */
export function ago(then: number, now: number): string {
  const minutes = Math.max(0, Math.round((now - then) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

/** One agent a step can be given, as a list offers it. */
export interface TargetChoice {
  readonly value: string;
  readonly label: string;
  readonly target: Target;
}

function openChoice(agent: AgentChoice): TargetChoice {
  const title = agent.title.trim();
  return {
    value: `pane:${agent.pane}`,
    label: `${agent.label} · ${agent.host}${title !== "" && title !== agent.label ? ` · ${title.slice(0, 40)}` : ""}`,
    target: { kind: "pane", pane: agent.pane },
  };
}

export function valueOf(target: Target): string {
  return target.kind === "pane"
    ? `pane:${target.pane}`
    : `start:${target.agent ?? ""}|${target.profile ?? ""}|${target.machine ?? ""}`;
}

/** The agents that are open, and the new ones that can be opened, here and in WSL. */
export function targetChoices(shown: Shown, except?: string): { open: TargetChoice[]; fresh: TargetChoice[] } {
  const open = shown.agents.filter((one) => one.pane !== except).map(openChoice);
  const places = [{ id: undefined as string | undefined, label: "This PC" }, ...shown.machines];
  const fresh = shown.starts.flatMap((start) =>
    places.map((place): TargetChoice => {
      const target: Target = {
        kind: "start",
        agent: start.agent,
        label: start.label,
        ...(start.profile !== undefined ? { profile: start.profile } : {}),
        ...(place.id !== undefined ? { machine: place.id, machineLabel: place.label } : {}),
      };
      return { value: valueOf(target), label: `New ${start.label} · ${place.label}`, target };
    }),
  );
  return { open, fresh };
}

/** The runs that are under way, then the others, each newest first. */
export function ordered(runs: readonly Run[]): Run[] {
  return [...runs].sort((a, b) => Number(b.state === "running") - Number(a.state === "running") || b.began - a.began);
}
