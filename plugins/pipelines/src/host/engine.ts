/**
 * How a run moves on. Nothing here reaches the application: given a run and what is
 * known of its agents now, it says how the run stands next and what is to be done about
 * it, and the plugin's code does that and comes back with what happened.
 *
 * A step is over when its agent has ended its turn and its note is written, both: an
 * agent that says it is done is not believed without the note, and a note written
 * while the agent still works is not taken until it stops.
 */

import {
  NOTE_MAX,
  NUDGES_MAX,
  type Pipeline,
  type Run,
  type RunState,
  type RunStep,
  type Step,
  type StepState,
} from "../shared.ts";

/** How long after it was told something an agent is given to be seen at work. */
export const GRACE_MS = 15_000;

/** What is known of a run's agents at one moment. */
export interface Facts {
  readonly now: number;
  /** How the agent in each pane stands: `work`, `wait`, `done` or `idle`. A pane that is not here holds none. */
  readonly agents: ReadonlyMap<string, string>;
  /** The steps whose note was looked for, and what was found: the note, or null. */
  readonly notes: ReadonlyMap<string, string | null>;
}

/** Something for the plugin's code to do. */
export type Effect =
  /** Hand the step what came before it and its work. */
  | { readonly type: "begin"; readonly step: string }
  /** Ask the step's agent for its note. */
  | { readonly type: "nudge"; readonly step: string }
  /** Tell the developer a handoff waits for them. */
  | { readonly type: "review"; readonly step: string }
  /** Keep the end of what the step's agent said, for a step that wants it. */
  | { readonly type: "excerpt"; readonly step: string }
  | { readonly type: "ended"; readonly state: RunState };

const OVER: readonly StepState[] = ["done", "failed", "skipped"];

export function stepOf(pipeline: Pipeline, id: string): Step | undefined {
  return pipeline.steps.find((step) => step.id === id);
}

export function runStep(run: Run, id: string): RunStep | undefined {
  return run.steps.find((step) => step.id === id);
}

/** What is wrong with a pipeline, in words for the developer, or null. */
export function problemOf(pipeline: Pipeline): string | null {
  if (pipeline.name.trim() === "") return "Give the pipeline a name.";
  if (pipeline.steps.length === 0) return "A pipeline has at least one step.";
  if (pipeline.steps.length > 12) return "A pipeline has twelve steps at most.";
  const ids = new Set<string>();
  for (const step of pipeline.steps) {
    if (ids.has(step.id)) return "Two steps have the same id.";
    ids.add(step.id);
    if (step.name.trim() === "") return "Give every step a name.";
  }
  for (const step of pipeline.steps) {
    for (const before of step.after) {
      if (before === step.id) return `"${step.name}" cannot come after itself.`;
      if (!ids.has(before)) return `"${step.name}" comes after a step that is not there.`;
    }
    if (step.adopt && step.after.length > 0) return `"${step.name}" goes on with work under way, so it comes first.`;
    if (step.adopt && step.target.kind !== "pane") return `"${step.name}" goes on with work under way, so it names an open agent.`;
  }
  // Every step can be reached: taking away those whose steps before are taken leaves none.
  const taken = new Set<string>();
  for (;;) {
    const next = pipeline.steps.filter((step) => !taken.has(step.id) && step.after.every((before) => taken.has(before)));
    if (next.length === 0) break;
    for (const step of next) taken.add(step.id);
  }
  if (taken.size !== pipeline.steps.length) return "The steps wait on one another in a circle.";
  // Two steps under way at once in one pane would be told over each other.
  const panes = pipeline.steps.flatMap((step) => (step.target.kind === "pane" ? [step.target.pane] : []));
  if (!pipeline.steps.some((step) => step.after.length === 0)) return "No step can begin.";
  for (const pane of new Set(panes)) {
    const sharing = pipeline.steps.filter((step) => step.target.kind === "pane" && step.target.pane === pane);
    for (const one of sharing) {
      for (const other of sharing) {
        if (one.id < other.id && !comesAfter(pipeline, one.id, other.id) && !comesAfter(pipeline, other.id, one.id)) {
          return `"${one.name}" and "${other.name}" use the same agent and could run at once.`;
        }
      }
    }
  }
  return null;
}

/** Whether `later` waits, directly or through others, on `earlier`. */
function comesAfter(pipeline: Pipeline, later: string, earlier: string): boolean {
  const seen = new Set<string>();
  const look = (id: string): boolean => {
    if (seen.has(id)) return false;
    seen.add(id);
    const step = stepOf(pipeline, id);
    return step !== undefined && step.after.some((before) => before === earlier || look(before));
  };
  return look(later);
}

/** The columns a pipeline is drawn in: each step one further than the last it waits on. */
export function columnsOf(pipeline: Pipeline): Step[][] {
  const depth = new Map<string, number>();
  const of = (step: Step, seen: readonly string[]): number => {
    const known = depth.get(step.id);
    if (known !== undefined) return known;
    if (seen.includes(step.id)) return 0;
    const before = step.after.flatMap((id) => stepOf(pipeline, id) ?? []);
    const at = before.length === 0 ? 0 : 1 + Math.max(...before.map((one) => of(one, [...seen, step.id])));
    depth.set(step.id, at);
    return at;
  };
  const columns: Step[][] = [];
  for (const step of pipeline.steps) (columns[of(step, [])] ??= []).push(step);
  return columns.filter((column) => column !== undefined);
}

export function newRun(pipeline: Pipeline, id: string, now: number, permit?: string): Run {
  return {
    id,
    pipeline,
    state: "running",
    began: now,
    steps: pipeline.steps.map((step) => ({ id: step.id, state: "waiting" })),
    ...(permit !== undefined ? { permit } : {}),
  };
}

function change(run: Run, id: string, to: (step: RunStep) => RunStep): Run {
  return { ...run, steps: run.steps.map((step) => (step.id === id ? to(step) : step)) };
}

/** A step without what it wanted of the developer, or the words that went with it. */
function settled(step: RunStep): RunStep {
  const { needs: _needs, message: _message, ...rest } = step;
  return rest;
}

/** Whether a later step wants the end of what this step's agent said. */
function excerptWanted(pipeline: Pipeline, id: string): boolean {
  return pipeline.steps.some((step) => step.after.includes(id) && step.include.session === true);
}

/** The running steps whose agent has stopped: the ones whose note is worth looking for. */
export function notesWanted(run: Run, agents: ReadonlyMap<string, string>): string[] {
  if (run.state !== "running") return [];
  return run.steps
    .filter((step) => {
      if (step.state !== "running" || step.pane === undefined || step.sending) return false;
      const state = agents.get(step.pane);
      return state === "done" || state === "idle";
    })
    .map((step) => step.id);
}

/** Moves a run on as far as what is known lets it, and says what is to be done. */
export function tick(run: Run, facts: Facts): { run: Run; effects: Effect[] } {
  if (run.state !== "running") return { run, effects: [] };
  const effects: Effect[] = [];
  let next = run;
  for (const step of run.pipeline.steps) {
    const now = runStep(next, step.id);
    if (!now) continue;
    if (now.state === "waiting") {
      const before = step.after.flatMap((id) => runStep(next, id) ?? []);
      if (!before.every((one) => one.state === "done" || one.state === "skipped")) continue;
      if (step.adopt && step.target.kind === "pane") {
        const pane = step.target.pane;
        next = change(next, step.id, (one) => ({ ...one, state: "running", pane, since: facts.now, worked: true, nudges: 0 }));
      } else if (step.gate === "review" && before.some((one) => one.state === "done")) {
        next = change(next, step.id, (one) => ({ ...one, state: "review" }));
        effects.push({ type: "review", step: step.id });
      } else {
        next = change(next, step.id, (one) => ({ ...one, state: "starting", sending: true }));
        effects.push({ type: "begin", step: step.id });
      }
      continue;
    }
    if (now.state === "starting" && !now.sending) {
      // It could not be told before: its agent was at work, or waited on the developer.
      const state = step.target.kind === "pane" ? facts.agents.get(step.target.pane) : "idle";
      if (state === undefined) {
        next = change(next, step.id, (one) => ({ ...settled(one), state: "failed", message: "Its agent is no longer there." }));
      } else if (state === "done" || state === "idle") {
        next = change(next, step.id, (one) => ({ ...settled(one), sending: true }));
        effects.push({ type: "begin", step: step.id });
      }
      continue;
    }
    if (now.state !== "running" || now.pane === undefined || now.sending) continue;
    const state = facts.agents.get(now.pane);
    if (state === undefined) {
      next = change(next, step.id, (one) => ({ ...settled(one), state: "failed", message: "Its agent is no longer there." }));
      continue;
    }
    if (state === "work") {
      if (!now.worked || now.needs !== undefined) next = change(next, step.id, (one) => ({ ...settled(one), worked: true }));
      continue;
    }
    if (state === "wait") {
      if (now.needs !== "answer") next = change(next, step.id, (one) => ({ ...one, needs: "answer", message: "Its agent waits for your answer." }));
      continue;
    }
    if (!facts.notes.has(step.id)) continue;
    const note = facts.notes.get(step.id) ?? null;
    if (note !== null && note.trim() !== "") {
      next = change(next, step.id, (one) => ({ ...settled(one), state: "done", note: note.slice(0, NOTE_MAX) }));
      if (excerptWanted(run.pipeline, step.id)) effects.push({ type: "excerpt", step: step.id });
      continue;
    }
    // Ready, and no note. Just told, it may not have begun yet.
    if (!now.worked && facts.now - (now.since ?? 0) < GRACE_MS) continue;
    if ((now.nudges ?? 0) < NUDGES_MAX) {
      next = change(next, step.id, (one) => ({
        ...settled(one),
        nudges: (one.nudges ?? 0) + 1,
        worked: false,
        since: facts.now,
        sending: true,
      }));
      effects.push({ type: "nudge", step: step.id });
    } else if (now.needs !== "note") {
      next = change(next, step.id, (one) => ({ ...one, needs: "note", message: "Its agent stopped without writing its note." }));
    }
  }
  const ended = endOf(next);
  if (ended !== null) {
    next = { ...next, state: ended, ended: facts.now };
    effects.push({ type: "ended", state: ended });
  }
  return { run: next, effects };
}

/** How a run has ended, if nothing in it can move any more. */
function endOf(run: Run): RunState | null {
  if (run.steps.some((step) => step.state === "review" || step.state === "starting" || step.state === "running")) return null;
  const failed = run.steps.some((step) => step.state === "failed");
  if (run.steps.every((step) => OVER.includes(step.state))) return failed ? "failed" : "done";
  // What still waits, waits on a step that failed.
  return failed ? "failed" : null;
}

/** A step was told its work, in this pane. */
export function begun(run: Run, id: string, pane: string, now: number): Run {
  return change(run, id, (step) => {
    const { sending: _sending, ...rest } = settled(step);
    return { ...rest, state: "running", pane, since: now, worked: false, nudges: 0 };
  });
}

/** A step was asked for its note. */
export function nudged(run: Run, id: string): Run {
  return change(run, id, (step) => {
    const { sending: _sending, ...rest } = step;
    return rest;
  });
}

/**
 * A step could not be told. Where its agent was only busy it is tried again when the
 * agent is ready; otherwise the step fails, with why.
 */
export function notSent(run: Run, id: string, again: boolean, message: string): Run {
  return change(run, id, (step) => {
    const { sending: _sending, ...rest } = step;
    if (step.state === "running") return { ...rest, needs: "note", message };
    return again ? { ...rest, message } : { ...rest, state: "failed", message };
  });
}

/** The developer passes a handoff on, with the notes as they left them and their words. */
export function deliver(run: Run, id: string, edited: Readonly<Record<string, string>>, said: string): Run {
  if (runStep(run, id)?.state !== "review") return run;
  return change(run, id, (step) => ({
    ...settled(step),
    state: "starting",
    edited,
    ...(said.trim() !== "" ? { said: said.trim() } : {}),
  }));
}

export function skip(run: Run, id: string): Run {
  const state = runStep(run, id)?.state;
  if (state === undefined || state === "done" || state === "skipped") return run;
  return change(run, id, (step) => {
    const { sending: _sending, ...rest } = settled(step);
    return { ...rest, state: "skipped" };
  });
}

/** Tries a step again: one that failed is told anew, one that owes its note is asked again. */
export function retry(run: Run, id: string): Run {
  const step = runStep(run, id);
  if (!step) return run;
  const live: Run = run.state === "failed" ? withoutEnd({ ...run, state: "running" }) : run;
  if (step.state === "failed") return change(live, id, (one) => ({ ...settled(one), state: "starting" }));
  if (step.state === "running" && step.needs !== undefined) {
    return change(live, id, (one) => ({ ...settled(one), nudges: 0, worked: true }));
  }
  return run;
}

function withoutEnd(run: Run): Run {
  const { ended: _ended, ...rest } = run;
  return rest;
}

/** The developer takes a step as done, with the note they give for it. */
export function finish(run: Run, id: string, note: string): Run {
  const step = runStep(run, id);
  if (!step || step.state === "done" || step.state === "skipped" || step.state === "waiting") return run;
  const live: Run = run.state === "failed" ? withoutEnd({ ...run, state: "running" }) : run;
  return change(live, id, (one) => {
    const { sending: _sending, ...rest } = settled(one);
    return { ...rest, state: "done", note: note.slice(0, NOTE_MAX) };
  });
}

export function stop(run: Run, now: number): Run {
  return run.state === "running" ? { ...run, state: "stopped", ended: now } : run;
}

/** Keeps the end of what a step's agent said. */
export function withExcerpt(run: Run, id: string, excerpt: string): Run {
  return change(run, id, (step) => ({ ...step, excerpt }));
}

/** The panes a run types into as it goes: those of its steps that name an open agent. */
export function panesOf(pipeline: Pipeline): string[] {
  return [...new Set(pipeline.steps.flatMap((step) => (step.target.kind === "pane" ? [step.target.pane] : [])))];
}

/** How many handoffs wait for the developer, over all runs. */
export function waitingCount(runs: readonly Run[]): number {
  return runs
    .filter((run) => run.state === "running")
    .reduce((count, run) => count + run.steps.filter((step) => step.state === "review" || step.needs !== undefined).length, 0);
}
