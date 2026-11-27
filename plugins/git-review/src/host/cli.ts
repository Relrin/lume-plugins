/**
 * The plugin's word on the command line: `lume review`, which has the profile chosen
 * for reviews look at some commits and prints what it finds as it comes.
 *
 * A word's command is called with what was typed, and then again and again with what
 * it gave back as `next`, until it gives a code; each call is answered within a short
 * while, so a long review is many calls.
 */

import { FAILURES, type Place } from "../shared.ts";
import * as gitio from "./git.ts";
import { type Call, startJob, stepJob } from "./jobs.ts";
import { reviewPrompt } from "./prompts.ts";
import { forLog, isSingle, parseReview, REVIEW_USAGE } from "./range.ts";

/** What one call of a word's command gives back. */
export interface VerbStep {
  out?: string;
  err?: string;
  next?: { ticket: string; at: number; line: boolean };
  code?: number;
}

/** How many new files are named to the agent. */
const UNTRACKED_NAMED = 100;

/** Why an answer that ended is not whole, where it is not. */
const CUT: Readonly<Record<string, string>> = {
  max_tokens: "the review was cut off: it reached the model's limit",
  max_turn_requests: "the agent stopped after as many steps as it takes in one turn",
  refusal: "the agent declined to go on with this",
  output_limit: "the review was cut off: it was longer than a run collects",
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" ? code : "failed";
}

/** What is to be reviewed, read from the repository. */
interface Subject {
  /** How the agent is told what it is looking at. */
  readonly what: string;
  readonly commits: string;
  readonly changes: gitio.Shown;
  readonly untracked: readonly string[];
}

/** The changes that are not committed: staged, not staged, and the names of new files. */
async function uncommitted(root: Place): Promise<Subject> {
  const committed = await gitio.isCommit(root, "HEAD");
  const [changes, untracked] = await Promise.all([
    gitio.changesOf(root, committed ? gitio.commits("HEAD") : ["--cached"]),
    gitio.untrackedPaths(root, UNTRACKED_NAMED),
  ]);
  return { what: "the changes that are not committed yet", commits: "", changes, untracked };
}

/**
 * What a range that was typed names. With none: what the branch has that the one it
 * follows on the server has not, or else what is not committed.
 */
async function subjectOf(root: Place, range: string | undefined): Promise<Subject> {
  if (range === undefined) {
    const upstream = await gitio.upstreamOf(root);
    if (upstream !== null) {
      const changes = await gitio.changesOf(root, gitio.commits(`${upstream}...HEAD`));
      if (changes.patch.trim() !== "" || changes.stat.trim() !== "") {
        return {
          what: `what this branch adds to ${upstream} (${upstream}...HEAD)`,
          commits: await gitio.commitsText(root, gitio.commits(`${upstream}..HEAD`)),
          changes,
          untracked: [],
        };
      }
    }
    return uncommitted(root);
  }
  if (isSingle(range)) {
    if (!(await gitio.isCommit(root, range))) {
      throw new lume.LumeError("invalid", `${range} is not a commit here.`);
    }
    return {
      what: `the commit ${range}`,
      commits: await gitio.commitsText(root, ["-n1", ...gitio.commits(range)]),
      changes: await gitio.commitChanges(root, range),
      untracked: [],
    };
  }
  return {
    what: `the changes ${range}`,
    commits: await gitio.commitsText(root, gitio.commits(forLog(range))),
    changes: await gitio.changesOf(root, gitio.commits(range)),
    untracked: [],
  };
}

/** One call of `lume review`'s command. */
export async function reviewVerb(call: Call, args: unknown): Promise<VerbStep> {
  const asked = record(args);
  const next = asked["next"];
  if (next === undefined || next === null) {
    const argv = Array.isArray(asked["argv"])
      ? asked["argv"].filter((word): word is string => typeof word === "string")
      : [];
    const parsed = parseReview(argv);
    if (!parsed.ok) {
      if (parsed.help) return { out: `${REVIEW_USAGE}\n`, code: 0 };
      return { err: `lume review: ${parsed.why}\n${REVIEW_USAGE}\n`, code: 2 };
    }
    const cwd = typeof asked["cwd"] === "string" ? asked["cwd"] : "";
    // What the command line is typed in is a folder of this machine.
    const root = cwd === "" ? null : await gitio.rootOf({ root: cwd }).catch(() => null);
    if (root === null) {
      return { err: `lume review: not a git repository: ${cwd === "" ? "(no folder)" : cwd}\n`, code: 2 };
    }
    let subject: Subject;
    try {
      subject = await subjectOf({ root }, parsed.range);
    } catch (error) {
      // Git did not know the commits that were typed, or could not read them.
      const typed = codeOf(error) === FAILURES.failed || codeOf(error) === "invalid";
      return { err: `lume review: ${wordsOf(error)}\n`, code: typed ? 2 : 1 };
    }
    const { changes, untracked } = subject;
    if (changes.patch.trim() === "" && changes.stat.trim() === "" && untracked.length === 0) {
      return { out: "Nothing to review.\n", code: 0 };
    }
    try {
      const ticket = await startJob(
        call,
        "review",
        reviewPrompt(subject.what, subject.commits, changes, untracked),
        root,
        parsed.profile,
      );
      return { next: { ticket, at: 0, line: true } };
    } catch (error) {
      return { err: `lume review: ${wordsOf(error)}\n`, code: 1 };
    }
  }
  const held = record(next);
  const ticket = typeof held["ticket"] === "string" ? held["ticket"] : "";
  const from = typeof held["at"] === "number" ? held["at"] : 0;
  let step: Awaited<ReturnType<typeof stepJob>>;
  try {
    step = await stepJob(call, "review", ticket, from, asked["cancel"] === true);
  } catch (error) {
    return { err: `lume review: ${wordsOf(error)}\n`, code: 1 };
  }
  // Whether what was printed so far ends its line, so the last one can be ended.
  const line = step.text === "" ? held["line"] !== false : step.text.endsWith("\n");
  if (step.state === "running") {
    return { ...(step.text !== "" ? { out: step.text } : {}), next: { ticket, at: step.at, line } };
  }
  const ended = `${step.text}${line ? "" : "\n"}`;
  const printed = ended !== "" ? { out: ended } : {};
  if (step.state === "cancelled") return { ...printed, code: 130 };
  if (step.state === "failed") {
    return { ...printed, err: `lume review: ${step.message ?? "the review failed"}\n`, code: 1 };
  }
  const cut = step.stop !== undefined ? CUT[step.stop] : undefined;
  return { ...printed, ...(cut !== undefined ? { err: `lume review: ${cut}\n` } : {}), code: 0 };
}
