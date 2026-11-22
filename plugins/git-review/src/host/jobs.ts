/**
 * Work an agent does once and answers in text: a commit message, a pull request, a
 * review. The agents plugin runs it with the profile the user chose for that kind of
 * work, and declines whatever the agent asks leave for; this only starts the run and
 * asks after it until it is over.
 */

import { FAILURES, type Job, JOB_LABELS } from "../shared.ts";

/** A call of one of the agents plugin's services. */
export type Call = (name: string, args: Record<string, unknown>) => Promise<unknown>;

/** A piece of work that did not get done, with the plugin's kind of failure. */
export class JobFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "JobFailure";
  }
}

/** What the agents plugin says of a run when asked. */
export interface JobStep {
  readonly state: "running" | "done" | "failed" | "cancelled";
  /** What the agent said since the place that was asked from. */
  readonly text: string;
  /** The place to ask from next. */
  readonly at: number;
  /** Why an answer that ended is not whole, where it is not. */
  readonly stop?: string;
  readonly message?: string;
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "failed";
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The line that says a kind of work has no profile. */
export function offLine(job: Job): string {
  return `No profile is set for ${JOB_LABELS[job]}. Choose one in Coding agents settings.`;
}

/** A failure of the agents plugin as one of this plugin's. */
function failure(job: Job, error: unknown): JobFailure {
  if (error instanceof JobFailure) return error;
  const code = codeOf(error);
  if (code === "agents.job-off") return new JobFailure(FAILURES.jobOff, offLine(job), { job });
  if (code === "not_found" || code === "denied") {
    return new JobFailure(
      FAILURES.noAgent,
      "The Coding agents add-on is not installed, or is older than this needs.",
    );
  }
  return new JobFailure(FAILURES.failed, wordsOf(error));
}

/** Starts a run and gives its ticket. With a profile named, that one does the work. */
export async function startJob(
  call: Call,
  job: Job,
  prompt: string,
  cwd: string,
  profile?: string,
): Promise<string> {
  try {
    const started = (await call("run", {
      job,
      ...(profile === undefined ? {} : { profile }),
      prompt,
      cwd,
      allow: "deny",
    })) as { ticket?: unknown } | null;
    if (typeof started?.ticket !== "string" || started.ticket === "") {
      throw new JobFailure(FAILURES.failed, "The agents add-on did not start the run.");
    }
    return started.ticket;
  } catch (error) {
    throw failure(job, error);
  }
}

/**
 * Asks after a run: what the agent said since `after`, and whether it is over. The
 * answer is waited for a while when there is nothing new. With `cancel` the run is
 * stopped first.
 */
export async function stepJob(
  call: Call,
  job: Job,
  ticket: string,
  after: number,
  cancel = false,
): Promise<JobStep> {
  let told: Record<string, unknown>;
  try {
    told = ((await call("result", { ticket, after, ...(cancel ? { cancel: true } : {}) })) ??
      {}) as Record<string, unknown>;
  } catch (error) {
    throw failure(job, error);
  }
  const state = told["state"];
  return {
    state:
      state === "done" || state === "failed" || state === "cancelled" ? state : "running",
    text: typeof told["text"] === "string" ? told["text"] : "",
    at: typeof told["at"] === "number" ? told["at"] : after,
    ...(typeof told["stop"] === "string" ? { stop: told["stop"] } : {}),
    ...(typeof told["message"] === "string" ? { message: told["message"] } : {}),
  };
}

export interface RunOptions {
  /** A profile to use in place of the one chosen for this kind of work. */
  readonly profile?: string;
  /** Told the run's ticket once it has one. */
  onTicket?(ticket: string): void;
  /** Told each piece of the answer as it comes. */
  onText?(text: string): void;
  /** Asked between pieces: true stops the run. */
  cancelled?(): boolean;
}

/** What a run gave. One that was stopped gives what had come by then. */
export interface Ran {
  readonly text: string;
  readonly stopped: boolean;
  readonly stop?: string;
}

/** Runs a piece of work to its end and gives the whole answer. */
export async function runJob(
  call: Call,
  job: Job,
  prompt: string,
  cwd: string,
  options: RunOptions = {},
): Promise<Ran> {
  const ticket = await startJob(call, job, prompt, cwd, options.profile);
  options.onTicket?.(ticket);
  let text = "";
  let at = 0;
  for (;;) {
    const step = await stepJob(call, job, ticket, at, options.cancelled?.() === true);
    at = step.at;
    if (step.text !== "") {
      text += step.text;
      options.onText?.(step.text);
    }
    if (step.state === "running") continue;
    if (step.state === "failed") {
      throw new JobFailure(FAILURES.failed, step.message ?? "The agent could not finish.");
    }
    return {
      text,
      stopped: step.state === "cancelled",
      ...(step.stop === undefined ? {} : { stop: step.stop }),
    };
  }
}
