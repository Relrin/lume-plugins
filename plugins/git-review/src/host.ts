/**
 * The plugin's code. It finds the repository the user is working in, reads it with
 * git, and keeps what the views show of it in one piece, the snapshot, which it sends
 * them whenever something in it changes. The views draw; everything that touches the
 * repository is done here, by git, when a view asks.
 *
 * What the user decides while reviewing (hunks accepted or rejected, notes on lines)
 * is kept with the plugin's data for each repository, so it is there again after a
 * restart. Nothing in the repository changes because of a mark or a note: rejected
 * hunks are reverted only when the user applies the review, and is asked first.
 *
 * A terminal need not be on this machine: one in WSL, over SSH or on a Rex server is
 * somewhere else, and its repository is read with the git that is there. That needs the
 * user's word for each machine, which the view asks for when the user presses its
 * button, and never by itself.
 */

import {
  type Args,
  type Blocked,
  CALLS,
  type Display,
  DISPLAY_DEFAULT,
  type Drafted,
  type DraftPiece,
  EVENTS,
  FAILURES,
  type FileDiff,
  type FileEntry,
  type FileSides,
  type HistoryStream,
  type Mark,
  markKey,
  type Job,
  type Known,
  type MachineFailure,
  type Note,
  type Opened,
  type Outcome,
  type Place,
  type PullDraft,
  type Recipient,
  samePlace,
  type Reviewer,
  type ReviewState,
  type SendAnswer,
  type Shown,
  SLOW,
  type Snapshot,
  type Source,
  type Stash,
  VIEWS,
} from "./shared.ts";
import * as gitio from "./host/git.ts";
import { git, type Tree } from "./host/git.ts";
import {
  patchOf,
  sidesOf,
  splitFiles,
  type SplitPatch,
  splitPatch,
  tidyPath,
} from "./host/patch.ts";
import {
  defaultRecipient,
  deliverAll,
  fromList,
  fromTargets,
  groupNotes,
  labelOf,
  NOBODY,
  type Reach,
  reachable,
  recipientOf,
} from "./host/recipients.ts";
import { folderOf, knownOf, placeKey, reportedFolder, reportedPlace } from "./host/places.ts";
import { reviewText, noteText } from "./host/review.ts";
import { reviewVerb } from "./host/cli.ts";
import { type Call, JobFailure, runJob } from "./host/jobs.ts";
import { capPatch, commitPrompt, pullPrompt, reviewerPrompt, splitAnswer, tidyMessage } from "./host/prompts.ts";
import { canOpen, compareUrl, parseRemote } from "./host/remote.ts";
import { Repos } from "./host/repos.ts";
import { type AgentSession, agentsWrote, sourcesOf } from "./host/sources.ts";
import { anchorOf, parseFindings } from "./host/findings.ts";
import { fileState, toReview } from "./view/model.ts";

/** The plugin that reaches agents, by the id its manifest gives it. */
const AGENTS_PLUGIN = "addons.coding-agents";

/**
 * How often the tree is read while a view is open: on this machine, and on another,
 * where each reading is a few commands that go there and back.
 */
const POLL_MS = 2000;
const POLL_ELSEWHERE_MS = 5000;

/** Why the plugin asks to run git on another machine, as the user is shown it. */
const ALLOW_REASON =
  "Git review runs git there to show the repository your terminal is in, and to stage and commit its changes.";

/** How long after a session reported something the tree is read. */
const SETTLE_MS = 400;

/**
 * How many files have their hunks read ahead. Those git knows are read from one patch
 * of them all, so much of it in one go; the rest by a command each, so many at a time.
 */
const READ_AHEAD = 300;
const AT_ONCE = 4;
const CUT_AT_ONCE = 256 * 1024;

/** How many commits of the history a view is given at a time, and at most. */
const HISTORY_PAGE = 2000;
const HISTORY_MAX = 20_000;

/** The most of a patch a view is sent. */
const PATCH_MAX = 900 * 1024;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** What is kept of a review, for one repository. */
interface Review {
  marks: Record<string, Record<string, Mark>>;
  notes: Note[];
  /** The file that was on show, to show it again when the code starts again. */
  shown?: Shown;
}

/** One file's patch as it was last read. */
interface Read {
  readonly entry: FileEntry;
  readonly split: SplitPatch;
  readonly diff: FileDiff;
}

/** The repository that is followed: its top folder, and its machine where that is another. */
let root: Known | null = null;
/** The repository the user chose, which is kept to until the workspace changes. */
let pinned = false;
/**
 * The top folder of the repository each folder is in, or null for a folder git said
 * is in none, by `placeKey`. A folder git could not be asked about is not kept here.
 */
const roots = new Map<string, string | null>();
let known: Known[] = [];
/** The machines where repositories could not be looked for, and why, by machine. */
const blocked = new Map<string, Blocked>();
let tree: Tree | null = null;
let problem: Snapshot["problem"] = null;
let stashList: Stash[] = [];
let review: Review = { marks: {}, notes: [] };
let display: Display = DISPLAY_DEFAULT;
let shown: Shown = { kind: "none" };
let reach: Reach = NOBODY;
let canSend = false;
let revision = 0;
let treeRevision = 0;
const reads = new Map<string, Read>();
let open = 0;
let poll: number | null = null;
let settle: number | null = null;
let reading: Promise<void> | null = null;
let again = false;
let nextNote = 1;

function fail(code: string, message: string): never {
  throw new lume.LumeError(code, message);
}

function need(): Known {
  if (root === null) fail(FAILURES.noRepository, "No folder here is in a git repository.");
  return root;
}

/** The repository's folder, where it is one that this machine's agents can work in. */
function folderHere(what: string): string {
  const at = need();
  if (at.machine !== undefined) {
    fail(
      FAILURES.elsewhere,
      `Agents run on this machine, and this repository is on ${at.label ?? at.machine}: ${what}`,
    );
  }
  return at.root;
}

function now(): number {
  return Math.floor(Date.now() / 1000);
}

// What is kept between runs.

/**
 * Where the review of a repository is kept. One on this machine is kept where it
 * always was; one on another machine under a key that names the machine as well.
 */
const reviewKey = (of: Place) =>
  of.machine === undefined ? `review:${of.root}` : `review@${of.machine}:${of.root}`;

async function loadReview(of: Place): Promise<Review> {
  const kept = (await lume.kv.get(reviewKey(of))) as Partial<Review> | null;
  return {
    marks: kept?.marks ?? {},
    notes: Array.isArray(kept?.notes) ? kept.notes : [],
    ...(kept?.shown?.kind === "file" ? { shown: kept.shown } : {}),
  };
}

function saveReview(): void {
  if (root === null) return;
  if (shown.kind === "file") review.shown = shown;
  else delete review.shown;
  const empty =
    Object.keys(review.marks).length === 0 && review.notes.length === 0 && !review.shown;
  const done = empty
    ? lume.kv.delete(reviewKey(root))
    : lume.kv.set(reviewKey(root), review as unknown as Json);
  done.catch((error: unknown) => lume.log.warn("the review was not kept", error));
}

// The snapshot.

function snapshot(): Snapshot {
  const hunks: Record<string, number> = {};
  for (const [key, read] of reads) hunks[key] = read.split.hunks.length;
  return {
    revision,
    tree: treeRevision,
    repository: tree?.repository ?? null,
    problem,
    repositories: known,
    blocked: [...blocked.values()],
    files: tree?.files ?? [],
    stashes: stashList,
    marks: review.marks,
    hunks,
    notes: review.notes,
    sessions: reach.sessions,
    starts: reach.starts,
    jobs: reach.jobs,
    canSend,
    display,
    shown,
    sources: sourcesNow(),
    filter,
    reviewers: root === null ? [] : reviewers.filter((one) => samePlace(placeOfReviewer(one), root)),
  };
}

// Which agent session changed which file.

/** The agents plugin's sessions, as it last said them; none while it can't be asked. */
let agentSessions: AgentSession[] = [];
/** The source the files are filtered to, by its key; null for every file. */
let filter: string | null = null;
let hearingSessions = false;

/** The changed paths of a tree, each once. */
function pathsOf(files: readonly FileEntry[]): string[] {
  return [...new Set(files.map((file) => file.path))];
}

/** The sessions and subagents that changed files of the followed repository. */
function sourcesNow(): Source[] {
  if (root === null || tree === null || agentSessions.length === 0) return [];
  return sourcesOf(root, pathsOf(tree.files), agentSessions);
}

/** Asks the agents plugin for its sessions again; the views and listeners hear of a change. */
async function readSessions(): Promise<void> {
  let listed: unknown;
  try {
    listed = await lume.services.call(AGENTS_PLUGIN, "sessions");
    sessionsKnown = Array.isArray(listed);
  } catch {
    listed = [];
    sessionsKnown = false;
  }
  if (!hearingSessions && sessionsKnown) {
    hearingSessions = true;
    try {
      lume.services.onEvent(AGENTS_PLUGIN, "sessions", () => {
        void readSessions();
      });
    } catch {
      hearingSessions = false;
    }
  }
  const next = (Array.isArray(listed) ? listed : []) as AgentSession[];
  if (JSON.stringify(next) === JSON.stringify(agentSessions)) return;
  const wrote = agentsWrote(agentSessions, next);
  agentSessions = next;
  publish();
  void watchReviewers();
  // What an agent wrote is read at once, and not only at the next poll, which there is
  // none of while no view is open: the button's count would stay as it was before.
  if (wrote) soon();
}

// Reviewers: other agents asked to review some files, each in a chat of its own.

/** Whether the agents plugin's sessions were read the last time they were asked for. */
let sessionsKnown = false;
let reviewers: Reviewer[] = [];
const REVIEWERS_KEY = "reviewers";
/** How many are kept, the newest; and how long one whose chat is not listed is waited for. */
const REVIEWERS_MAX = 50;
const LISTED_WAIT_MS = 60_000;
/** The most of the changes a reviewer is given in its first message. */
const REVIEW_PATCH_MAX = 48 * 1024;

function placeOfReviewer(one: Reviewer): Place {
  return one.machine === undefined ? { root: one.root } : { machine: one.machine, root: one.root };
}

function saveReviewers(): void {
  lume.kv.set(REVIEWERS_KEY, reviewers as unknown as Json).catch(() => undefined);
}

async function loadReviewers(): Promise<void> {
  const kept = await lume.kv.get(REVIEWERS_KEY).catch(() => null);
  reviewers = Array.isArray(kept) ? (kept as unknown as Reviewer[]) : [];
}

function setReviewer(id: string, change: Partial<Reviewer>): void {
  reviewers = reviewers.map((one) => (one.id === id ? { ...one, ...change } : one));
  saveReviewers();
  publish();
}

const watching = new Set<string>();

/** Follows the reviewers that work: once one's chat has ended its turn, its findings are read. */
async function watchReviewers(): Promise<void> {
  if (!sessionsKnown) return;
  const now = Date.now();
  // A reviewer whose chat was closed is let go of.
  const panes = new Set(agentSessions.map((one) => one.pane));
  const kept = reviewers.filter((one) => panes.has(one.pane) || now - one.at < LISTED_WAIT_MS);
  if (kept.length !== reviewers.length) {
    reviewers = kept;
    saveReviewers();
    publish();
  }
  for (const one of reviewers) {
    if (one.state !== "work" || watching.has(one.id)) continue;
    const chat = agentSessions.find((session) => session.pane === one.pane && session.kind === "chat");
    if (chat === undefined) continue;
    if (one.key !== chat.key) setReviewer(one.id, { key: chat.key });
    if (chat.state !== "done" && chat.state !== "idle") continue;
    watching.add(one.id);
    try {
      const reply = (await lume.services.call(AGENTS_PLUGIN, "reply", { key: chat.key })) as {
        text?: unknown;
        at?: unknown;
      } | null;
      // Ended before it was asked: its turn on the review has not begun yet.
      if (typeof reply?.at !== "number" || reply.at < one.at) continue;
      await finishReviewer(one, typeof reply.text === "string" ? reply.text : "");
    } catch (error) {
      lume.log.warn("a reviewer's answer could not be read", error);
    } finally {
      watching.delete(one.id);
    }
  }
}

/** Puts a reviewer's findings on the lines, as pending notes of its own. */
async function finishReviewer(one: Reviewer, answer: string): Promise<void> {
  const found = parseFindings(answer, one.files);
  if (found === null) {
    setReviewer(one.id, { state: "failed", findings: 0 });
    lume.ui.toast(`${one.label} finished without findings Lume could read`, "warning").catch(() => undefined);
    return;
  }
  const place = placeOfReviewer(one);
  const here = root !== null && samePlace(place, root);
  const target = here ? review : await loadReview(place);
  const files = here && tree !== null ? tree.files : (await gitio.readTree(place, null).catch(() => null))?.files ?? [];
  const hunksOf = new Map<string, Awaited<ReturnType<typeof readFile>>["split"]["hunks"]>();
  let added = 0;
  for (const finding of found) {
    const entry =
      files.find((file) => file.path === finding.path && !file.staged && !file.untracked) ??
      files.find((file) => file.path === finding.path);
    if (entry === undefined) continue;
    const key = markKey(entry.path, entry.staged);
    let hunks = hunksOf.get(key);
    if (hunks === undefined) {
      const ran = await gitio.diffOf(place, entry).catch(() => null);
      hunks = ran === null ? [] : splitPatch(ran.stdout).hunks;
      hunksOf.set(key, hunks);
    }
    const anchor = anchorOf(hunks, finding.line);
    if (anchor === null) continue;
    added += 1;
    target.notes.push({
      id: `n${Date.now().toString(36)}${nextNote++}`,
      path: entry.path,
      staged: entry.staged,
      side: "additions",
      line: anchor.line,
      ...(anchor.inDiff && finding.endLine !== undefined ? { endLine: finding.endLine } : {}),
      kind: finding.kind,
      text: anchor.inDiff ? finding.text : `(Line ${finding.line}) ${finding.text}`,
      quote: anchor.quote,
      sent: false,
      resolved: false,
      time: now(),
      from: { reviewer: one.id, label: one.label },
    });
  }
  if (here) saveReview();
  else await lume.kv.set(reviewKey(place), target as unknown as Json).catch(() => undefined);
  const first = found.find((finding) => files.some((file) => file.path === finding.path))?.path;
  setReviewer(one.id, { state: "done", findings: added, ...(first === undefined ? {} : { first }) });
  lume.ui
    .toast(`${one.label} finished: ${added === 1 ? "1 finding" : `${added} findings`} on the lines`)
    .catch(() => undefined);
}

/** Starts another agent reviewing some files, in a chat of its own, and follows it. */
async function startReviewer(args: Args["startReview"]): Promise<Reviewer> {
  const folder = folderHere("a reviewer reviews changes on this machine only.");
  const place = need();
  const agent = args?.start?.agent;
  if (typeof agent !== "string" || agent === "") fail("invalid_args", "Say which agent reviews.");
  const present = pathsOf(tree?.files ?? []);
  const source = filter === null ? undefined : sourcesNow().find((one) => one.key === filter);
  const files =
    args.what === "file"
      ? present.filter((path) => path === args.path)
      : args.what === "session"
        ? [...(source?.files ?? [])]
        : present;
  if (files.length === 0) fail(FAILURES.noRepository, "There is nothing to review there.");
  const entries = (tree?.files ?? []).filter((file) => files.includes(file.path));
  const patches: string[] = [];
  let length = 0;
  for (const entry of entries) {
    if (length > REVIEW_PATCH_MAX) break;
    const ran = await gitio.diffOf(place, entry).catch(() => null);
    if (ran === null) continue;
    patches.push(ran.stdout);
    length += ran.stdout.length;
  }
  const patch = capPatch(patches.join(""), REVIEW_PATCH_MAX);
  const stat = entries
    .map((file) => `${file.status} ${file.path}${file.staged ? " (staged)" : ""}  +${file.added} -${file.removed}`)
    .join("\n");
  const notes = args.notes
    ? review.notes
        .filter((note) => !note.sent && !note.resolved && note.from === undefined && files.includes(note.path))
        .map((note) => `- ${note.path}:${note.line} [${note.kind}] ${note.text}`)
        .join("\n")
    : "";
  const text = reviewerPrompt(files, { stat, patch: patch.text, cut: patch.cut }, args.focus ?? "", notes);
  const started = (await lume.services.call(AGENTS_PLUGIN, "start", {
    agent,
    ...(typeof args.start.profile === "string" ? { profile: args.start.profile } : {}),
    job: "review",
    cwd: folder,
    text,
  })) as { pane?: unknown } | null;
  if (typeof started?.pane !== "string") fail(FAILURES.failed, "The agent's chat did not open.");
  const label = reach.starts.find((one) => one.agent === agent && one.profile === args.start.profile)?.label ?? agent;
  const title =
    args.what === "file"
      ? `Review: ${files[0]?.slice((files[0]?.lastIndexOf("/") ?? -1) + 1)}`
      : args.what === "session" && source !== undefined
        ? `Review: ${source.title}`
        : "Review: all changes";
  const owner =
    args.what === "session"
      ? (source?.key ?? null)
      : args.what === "file"
        ? (sourcesNow().find((one) => one.files.includes(files[0] ?? ""))?.key ?? null)
        : null;
  const made: Reviewer = {
    id: `r${Date.now().toString(36)}${nextNote++}`,
    pane: started.pane,
    agent,
    label,
    title,
    source: owner,
    files,
    state: "work",
    findings: 0,
    at: Date.now(),
    root: place.root,
    ...(place.machine === undefined ? {} : { machine: place.machine }),
  };
  reviewers = [...reviewers, made].slice(-REVIEWERS_MAX);
  saveReviewers();
  publish();
  lume.ui
    .toast(`${label} is reviewing ${files.length === 1 ? "1 file" : `${files.length} files`}${notes === "" ? "" : " with your notes"}`)
    .catch(() => undefined);
  return made;
}

/** How many of some changed files still have something to look at; untracked ones never do. */
function openOf(
  paths: readonly string[],
  files: readonly FileEntry[],
  marksOf: (key: string) => Readonly<Record<string, Mark>> | undefined,
  hunksOf: (key: string) => number,
): number {
  const wanted = new Set(paths);
  const open = new Set<string>();
  for (const file of files) {
    if (file.untracked || !wanted.has(file.path)) continue;
    const key = markKey(file.path, file.staged);
    if (toReview(fileState(marksOf(key), hunksOf(key)))) open.add(file.path);
  }
  return open.size;
}

/** What is known of a repository other than the followed one, for its sessions' review. */
interface Apart {
  readonly at: number;
  readonly place: Known;
  readonly print: string;
  readonly files: readonly FileEntry[];
  readonly marks: Review["marks"];
  /** The hunks' keys of each file's entry that was read, by `markKey`. */
  readonly hunks: ReadonlyMap<string, ReadonlySet<string>>;
}

/** How long what was read of another repository is used again. */
const APART_MS = 1500;
const apart = new Map<string, Apart>();

/** Reads another repository's changed files, and the hunks of those that sessions changed. */
async function readApart(place: Known): Promise<Apart> {
  const key = placeKey(place);
  const kept = apart.get(key);
  if (kept && Date.now() - kept.at < APART_MS) return kept;
  const read = await gitio.readTree(place, null);
  const marks = (await loadReview(place)).marks;
  const hunks = new Map(kept && kept.print === read.print ? kept.hunks : []);
  const wanted = new Set(sourcesOf(place, pathsOf(read.files), agentSessions).flatMap((one) => one.files));
  let counted = 0;
  for (const entry of read.files) {
    if (entry.untracked || !wanted.has(entry.path)) continue;
    const mark = markKey(entry.path, entry.staged);
    if (hunks.has(mark)) continue;
    if (counted >= READ_AHEAD) break;
    counted += 1;
    const ran = await gitio.diffOf(place, entry).catch(() => null);
    if (ran !== null) hunks.set(mark, new Set(splitPatch(ran.stdout).hunks.map((hunk) => hunk.key)));
  }
  const made: Apart = { at: Date.now(), place, print: read.print, files: read.files, marks, hunks };
  apart.set(key, made);
  return made;
}

/** The repositories the sessions are in, other than the followed one. */
async function otherRepositories(): Promise<Known[]> {
  const found = new Map<string, Known>();
  for (const session of agentSessions) {
    const folder = session.place?.folder ?? session.cwd;
    if (folder === undefined || folder === "") continue;
    const machine = session.place?.machine;
    const at = machine === undefined ? { root: folder } : { machine, label: machine, root: folder };
    const top = await repos.rootOf(at).catch(() => null);
    if (top === null) continue;
    const place: Known = { ...at, root: top };
    if (!samePlace(place, root)) found.set(placeKey(place), place);
  }
  return [...found.values()];
}

/** How the review of each session stands, in the followed repository and the others its sessions are in. */
async function reviewState(): Promise<ReviewState> {
  const sessions: ReviewState["sessions"][number][] = [];
  const machineOf = (place: Place) => (place.machine === undefined ? {} : { machine: place.machine });
  if (root !== null && tree !== null) {
    const files = tree.files;
    for (const source of sourcesNow()) {
      sessions.push({
        key: source.key,
        ...machineOf(root),
        root: root.root,
        files: source.files.length,
        open: openOf(source.files, files, (key) => review.marks[key], (key) => reads.get(key)?.split.hunks.length ?? 0),
      });
    }
  }
  for (const place of await otherRepositories()) {
    let read: Apart;
    try {
      read = await readApart(place);
    } catch {
      continue;
    }
    // Marks of hunks that are gone count for nothing.
    const marksOf = (key: string) => {
      const keys = read.hunks.get(key);
      const kept = read.marks[key];
      if (keys === undefined || kept === undefined) return kept;
      return Object.fromEntries(Object.entries(kept).filter(([hunk]) => keys.has(hunk)));
    };
    for (const source of sourcesOf(place, pathsOf(read.files), agentSessions)) {
      sessions.push({
        key: source.key,
        ...machineOf(place),
        root: place.root,
        files: source.files.length,
        open: openOf(source.files, read.files, marksOf, (key) => read.hunks.get(key)?.size ?? 0),
      });
    }
  }
  return { open: open > 0, filter, sessions };
}

let reviewRevision = 0;
let reviewTold: number | null = null;

/** Tells the plugins that listen that how the review stands may have changed. */
function reviewChanged(): void {
  reviewRevision += 1;
  if (reviewTold !== null) return;
  reviewTold = lume.timers.setTimeout(() => {
    reviewTold = null;
    lume.services.notify("review", { revision: reviewRevision }).catch(() => undefined);
  }, 100);
}

/** The first of a source's files that still has something to look at, else its first. */
function firstOf(source: Source): FileEntry | undefined {
  const files = (tree?.files ?? []).filter((file) => source.files.includes(file.path));
  const sorted = [...files].sort(
    (a, b) => Number(b.staged) - Number(a.staged) || a.path.localeCompare(b.path),
  );
  const state = (file: FileEntry) =>
    fileState(review.marks[keyOf(file)], reads.get(keyOf(file))?.split.hunks.length ?? 0);
  return sorted.find((file) => !file.untracked && toReview(state(file))) ?? sorted[0];
}

/** Filters the files to one source's, following the repository it is in, and shows its first file. */
async function openReview(session: string | null, path: string | null): Promise<void> {
  if (session !== null && !sourcesNow().some((one) => one.key === session)) {
    for (const place of await otherRepositories()) {
      const read = await readApart(place).catch(() => null);
      if (read === null) continue;
      if (sourcesOf(place, pathsOf(read.files), agentSessions).some((one) => one.key === session)) {
        pinned = true;
        await use(place);
        if (!known.some((one) => samePlace(one, place))) known = [place, ...known];
        await refresh(true);
        break;
      }
    }
  }
  filter = session;
  const source = session === null ? undefined : sourcesNow().find((one) => one.key === session);
  const chosen =
    path !== null
      ? tree?.files.find((file) => file.path === path && !file.untracked) ?? tree?.files.find((file) => file.path === path)
      : source === undefined
        ? undefined
        : firstOf(source);
  if (chosen !== undefined) shown = { kind: "file", path: chosen.path, staged: chosen.staged };
  saveReview();
  publish();
  await lume.ui.openView(VIEWS.review, { reuse: true });
  await showChanges();
}

/** Shows the panel of changed files and history beside the diff, its side opened if it was folded away. */
async function showChanges(): Promise<void> {
  await lume.commands
    .execute("lume.panel.show", { panel: `${lume.self.id}.${VIEWS.changes}` })
    .catch(() => undefined);
}

/** Whether the button in the top bar counts the changed files: the "notify" setting. */
let notify = true;

/** Whether `gh` is asked for the pull request of a branch: the "pull-requests" setting. */
let askPulls = true;

function readNotify(settings: Json): void {
  const pulls = (settings as Record<string, Json> | null)?.["pull-requests"];
  askPulls = typeof pulls === "boolean" ? pulls : true;
  const value = (settings as Record<string, Json> | null)?.["notify"];
  const next = typeof value === "boolean" ? value : true;
  if (next === notify) return;
  notify = next;
  publish();
}

lume.settings.onChange(readNotify);
lume.settings
  .get()
  .then(readNotify)
  .catch((error: unknown) => lume.log.error("the settings could not be read", error));

/** Tells the open views, and the status item, what there is now. */
function publish(): void {
  revision += 1;
  reviewChanged();
  const files = tree?.files ?? [];
  const paths = new Set(files.map((file) => file.path));
  const where = tree?.repository;
  lume.status
    .set("git", {
      // Nothing to count draws no mark on the button.
      text: where && notify && paths.size > 0 ? String(paths.size) : "",
      tooltip: where
        ? `${where.name}${where.machineLabel === undefined ? "" : ` (${where.machineLabel})`} on ${
            where.branch ?? where.head ?? "no branch"
          }: ${
            paths.size === 0 ? "nothing changed" : `${paths.size} changed`
          }`
        : "No git repository here",
    })
    .catch(() => undefined);
  if (open === 0) return;
  const snap = snapshot() as unknown as Json;
  for (const view of Object.values(VIEWS)) {
    lume.views.post(view, EVENTS.snapshot, snap).catch(() => undefined);
  }
}

// Which repository.

/** The kinds of failure that say a machine cannot be used now, and not anything of a folder. */
const MACHINE_KINDS: readonly string[] = [
  FAILURES.notAllowed,
  FAILURES.signIn,
  FAILURES.notConnected,
  FAILURES.noGit,
];

/** Keeps why a folder of another machine could not be looked at, to be shown with its machine. */
function block(folder: Known, error: unknown): void {
  const machine = folder.machine;
  if (machine === undefined) return;
  const code = error instanceof lume.LumeError ? String(error.code) : FAILURES.failed;
  const told = (error instanceof lume.LumeError ? error.data : null) as Partial<MachineFailure> | null;
  blocked.set(machine, {
    machine,
    label: typeof told?.label === "string" ? told.label : (folder.label ?? machine),
    code,
    message: error instanceof Error ? error.message : String(error),
  });
}

/**
 * The repository a folder is in, on the folder's machine. What git said is kept; a
 * folder git could not be asked about is not taken to be in no repository, and is
 * asked about again the next time.
 */
async function rootFor(folder: Known): Promise<Known | null> {
  const key = placeKey({ ...folder, root: tidyPath(folder.root) });
  const kept = roots.get(key);
  if (kept !== undefined) return kept === null ? null : knownOf(folder.machine, folder.label, kept);
  let found: string | null;
  try {
    found = await gitio.rootOf(folder);
  } catch (error) {
    block(folder, error);
    return null;
  }
  if (folder.machine !== undefined) blocked.delete(folder.machine);
  roots.set(key, found);
  return found === null ? null : knownOf(folder.machine, folder.label, found);
}

/**
 * The folders the terminals are in, and the workspace's own first: of this machine,
 * and of the other machines sessions are on, where the session's place names one.
 */
async function folders(): Promise<{ folders: Known[]; machines: Set<string> }> {
  const found: Known[] = [];
  const machines = new Set<string>();
  const workspace = await lume.workspace.root().catch(() => null);
  if (typeof workspace === "string" && workspace !== "") found.push({ root: workspace });
  const sessions = await lume.sessions.list().catch(() => []);
  for (const session of sessions) {
    if (session.exited) continue;
    if (session.place) {
      machines.add(session.place.machine);
      const there = reportedPlace(session.place);
      if (there !== null) found.push(there);
    } else if (session.cwd) {
      found.push({ root: folderOf(session.cwd) });
    }
  }
  return { folders: found, machines };
}

/** The repositories the workspace's folders are in, the root folder's first. */
async function findRepositories(): Promise<Known[]> {
  const seen = await folders();
  // A machine no session is on any more is not one to say anything of.
  for (const machine of [...blocked.keys()]) {
    if (!seen.machines.has(machine)) blocked.delete(machine);
  }
  const looked = await Promise.all(seen.folders.map(rootFor));
  const found: Known[] = [];
  for (const of of looked) {
    if (of !== null && !found.some((one) => samePlace(one, of))) found.push(of);
  }
  return found;
}

/** The repository that was last followed, as it was kept: a folder of this machine, or a place. */
function lastOf(kept: unknown): Place | null {
  if (typeof kept === "string" && kept !== "") return { root: kept };
  const told = (kept ?? {}) as Record<string, unknown>;
  const machine = told["machine"];
  const folder = told["root"];
  if (typeof machine !== "string" || machine === "" || typeof folder !== "string") return null;
  return { machine, root: folder };
}

async function use(next: Known | null): Promise<void> {
  if (next === root || samePlace(next, root)) return;
  root = next;
  tree = null;
  stashList = [];
  reads.clear();
  review = next === null ? { marks: {}, notes: [] } : await loadReview(next);
  shown = review.shown ?? { kind: "none" };
  treeRevision += 1;
  if (next === null) return;
  // One of this machine is kept as it always was: its folder alone.
  const kept: Json =
    next.machine === undefined ? next.root : { machine: next.machine, root: next.root };
  lume.kv.set("root", kept).catch(() => undefined);
}

async function choose(): Promise<void> {
  known = await findRepositories();
  const now = root;
  if (now !== null && (pinned || known.some((one) => samePlace(one, now)))) {
    if (!known.some((one) => samePlace(one, now))) known = [now, ...known];
    return;
  }
  const last = lastOf(await lume.kv.get("root").catch(() => null));
  await use(known.find((one) => samePlace(one, last)) ?? known[0] ?? null);
}

// Reading the tree.

function keyOf(file: Pick<FileEntry, "path" | "staged">): string {
  return markKey(file.path, file.staged);
}

function entryOf(path: string, staged: boolean): FileEntry | undefined {
  return tree?.files.find((file) => file.path === path && file.staged === staged);
}

/** What is kept of a file's patch, as git wrote it. */
function readOf(entry: FileEntry, patch: string, cut: boolean): Read {
  const split = splitPatch(patch);
  const truncated = cut || patch.length > PATCH_MAX;
  return {
    entry,
    split,
    diff: {
      path: entry.path,
      ...(entry.from === undefined ? {} : { from: entry.from }),
      staged: entry.staged,
      patch: truncated ? "" : patch,
      hunks: split.hunks.map(({ text: _text, ...hunk }) => hunk),
      binary: split.binary || entry.binary,
      truncated,
    },
  };
}

async function readFile(entry: FileEntry): Promise<Read> {
  const ran = await gitio.diffOf(need(), entry);
  return readOf(entry, ran.stdout, ran.truncated);
}

/** Lets what else waits for the plugin's code have its turn. */
function pause(): Promise<void> {
  return new Promise((resolve) => {
    lume.timers.setTimeout(() => resolve(), 0);
  });
}

/**
 * Reads the hunks of the files git knows from one patch of all that is staged, or of
 * all that is not, in place of a command for each file.
 */
async function readTogether(waiting: readonly FileEntry[], of: number): Promise<void> {
  for (const staged of [false, true]) {
    const wanted = waiting.filter((file) => !file.untracked && file.staged === staged);
    // One file is as quickly read on its own.
    if (wanted.length < 2) continue;
    let parts: Map<string, string>;
    try {
      const ran = await gitio.diffOfAll(need(), staged);
      parts = splitFiles(ran.stdout, ran.truncated);
    } catch {
      continue;
    }
    let cut = 0;
    for (const entry of wanted) {
      if (of !== treeRevision) return;
      const patch = parts.get(entry.path);
      if (patch === undefined) continue;
      reads.set(keyOf(entry), readOf(entry, patch, false));
      cut += patch.length;
      if (cut >= CUT_AT_ONCE) {
        cut = 0;
        await pause();
      }
    }
  }
}

/** Takes away the marks of hunks and files that are not there any more. */
function pruneMarks(): boolean {
  let changed = false;
  const present = new Set((tree?.files ?? []).map(keyOf));
  for (const key of Object.keys(review.marks)) {
    const read = reads.get(key);
    if (!present.has(key)) {
      delete review.marks[key];
      changed = true;
    } else if (read) {
      const keys = new Set(read.split.hunks.map((hunk) => hunk.key));
      const marks = review.marks[key] ?? {};
      for (const hunk of Object.keys(marks)) {
        if (!keys.has(hunk)) {
          delete marks[hunk];
          changed = true;
        }
      }
      if (Object.keys(marks).length === 0) delete review.marks[key];
    }
  }
  return changed;
}

/** Reads the hunks of the files that were not read yet, a few at a time. */
async function readAhead(of: number): Promise<void> {
  let waiting = (tree?.files ?? []).filter((file) => !reads.has(keyOf(file))).slice(0, READ_AHEAD);
  if (waiting.length === 0) return;
  const before = waiting.length;
  await readTogether(waiting, of);
  if (of !== treeRevision) return;
  waiting = waiting.filter((file) => !reads.has(keyOf(file)));
  // What was read together is shown while the rest is read one by one.
  if (waiting.length > 0 && waiting.length < before) publish();
  let at = 0;
  const worker = async () => {
    while (at < waiting.length && of === treeRevision) {
      const entry = waiting[at++];
      if (!entry) break;
      try {
        const read = await readFile(entry);
        if (of === treeRevision) reads.set(keyOf(entry), read);
      } catch {
        // A file that cannot be read now is read when it is shown, which says why.
      }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (of !== treeRevision) return;
  if (pruneMarks()) saveReview();
  publish();
}

async function readNow(force: boolean): Promise<void> {
  try {
    if (root === null) await choose();
    if (root === null) {
      // Where nothing was found here, a machine that could not be looked at says why.
      const before = JSON.stringify(problem);
      const [why] = blocked.values();
      problem = why
        ? { code: why.code, message: why.message, machine: why.machine, label: why.label }
        : { code: FAILURES.noRepository, message: "No folder here is in a git repository." };
      tree = null;
      if (JSON.stringify(problem) !== before) publish();
      return;
    }
    const read = await gitio.readTree(root, tree);
    const changed = tree === null || read.print !== tree.print;
    tree = read;
    problem = null;
    if (root.machine !== undefined) blocked.delete(root.machine);
    if (changed || force) {
      treeRevision += 1;
      if (changed) statusChanged(root);
      reads.clear();
      stashList = await gitio.stashes(root).catch(() => stashList);
      void readAhead(treeRevision);
    } else if (shown.kind === "file") {
      // A file can change and still count the same lines: the one on show is read
      // again, so what the user is looking at is never stale.
      const entry = entryOf(shown.path, shown.staged);
      const before = entry && reads.get(keyOf(entry));
      if (entry && before) {
        const after = await readFile(entry);
        if (after.diff.patch !== before.diff.patch) {
          reads.set(keyOf(entry), after);
          treeRevision += 1;
        } else {
          return;
        }
      } else {
        return;
      }
    } else {
      return;
    }
  } catch (error) {
    const code = error instanceof lume.LumeError ? String(error.code) : "failed";
    const message = error instanceof Error ? error.message : String(error);
    if (problem?.message === message) return;
    const told = (error instanceof lume.LumeError ? error.data : null) as Partial<MachineFailure> | null;
    const there =
      root?.machine !== undefined && (MACHINE_KINDS.includes(code) || code === FAILURES.folderGone)
        ? { machine: root.machine, label: typeof told?.label === "string" ? told.label : (root.label ?? root.machine) }
        : {};
    problem = { code, message, ...there };
    // A folder that is no repository any more is let go of.
    if (code === FAILURES.noGit || code === FAILURES.folderGone || /not a git repository/i.test(message)) {
      roots.clear();
      tree = null;
    }
    // A machine that cannot be used now: what was read there is not shown as if it were
    // still so. The repository stays the one followed, and is read again once it can be.
    if (MACHINE_KINDS.includes(code)) tree = null;
  }
  if (shown.kind === "file" && !entryOf(shown.path, shown.staged)) {
    // What was on show was committed, staged or reverted: its other half, if it has one.
    const other = tree?.files.find((file) => shown.kind === "file" && file.path === shown.path);
    shown = other ? { kind: "file", path: other.path, staged: other.staged } : { kind: "none" };
  }
  if (pruneMarks()) saveReview();
  publish();
}

/** Reads the tree, one reading at a time; a reading asked for meanwhile follows. */
function refresh(force = false): Promise<void> {
  if (reading) {
    again = again || force;
    return reading;
  }
  reading = readNow(force).finally(() => {
    reading = null;
    if (again) {
      again = false;
      void refresh(true);
    }
  });
  return reading;
}

/** After something was changed with git: everything is read again. */
async function changed(): Promise<Snapshot> {
  if (reading) await reading;
  await refresh(true);
  return snapshot();
}

// Agents.

async function findAgents(): Promise<void> {
  try {
    reach = fromTargets(await lume.services.call(AGENTS_PLUGIN, "targets"));
    canSend = true;
    return;
  } catch (error) {
    if (!(error instanceof lume.LumeError) || error.code !== "not_found") {
      // Turned off, or not allowed: reviews are kept here and not sent.
      reach = NOBODY;
      canSend = false;
      return;
    }
  }
  // An agents plugin from before it knew chats and profiles tells of its terminals.
  try {
    reach = fromList(await lume.services.call(AGENTS_PLUGIN, "list"));
    canSend = true;
  } catch {
    // Not installed at all.
    reach = NOBODY;
    canSend = false;
  }
}

/** How long the user may take over a send before it is given up on. */
const SEND_WAIT_MS = 15 * 60_000;

/**
 * Has the agents plugin say `text` to an agent: typed into the session that is named,
 * or as the first message of a new one in this repository's folder. The user may be
 * shown the text first and take their time, so the send is started and then asked
 * after until it went or was turned down.
 */
async function sendToAgent(to: Recipient, text: string): Promise<void> {
  const started = (
    to.kind === "session"
      ? await lume.services.call(AGENTS_PLUGIN, "send", { pane: to.pane, text })
      : await lume.services.call(AGENTS_PLUGIN, "start", {
          ...(to.profile === undefined ? {} : { profile: to.profile }),
          ...(to.agent === undefined ? {} : { agent: to.agent }),
          // Named neither: whatever reviews are done with.
          ...(to.profile === undefined && to.agent === undefined ? { job: "review" } : {}),
          // Never a folder of another machine, which would be taken for one of this one.
          cwd: folderHere("a new agent session cannot be started for it."),
          text,
        })
  ) as { ticket: string };
  const until = Date.now() + SEND_WAIT_MS;
  while (Date.now() < until) {
    const outcome = (await lume.services.call(AGENTS_PLUGIN, "outcome", {
      ticket: started.ticket,
    })) as { state: string; message?: string };
    if (outcome.state === "sent") return;
    if (outcome.state === "declined") fail(FAILURES.declined, "Nothing was sent.");
    if (outcome.state !== "waiting") {
      fail(FAILURES.failed, outcome.message ?? "The review could not be sent.");
    }
  }
  fail(FAILURES.failed, "Nobody answered whether to send the review.");
}

// What an agent writes: a commit message, a pull request.

const agents: Call = (name, args) => lume.services.call(AGENTS_PLUGIN, name, args as Json);

/** The drafts being written, by the ticket the view asked with. */
const drafts = new Map<string, { run?: string; stopped: boolean }>();

/** The drafts that were stopped before they were under way. */
const stoppedEarly = new Set<string>();

const draftKey = (from: From, ticket: string) => `${from.instance}:${ticket}`;

/**
 * Has the profile chosen for a kind of work answer `prompt`, telling the view that
 * asked each piece as it comes. A draft the user stops gives what had come by then.
 */
async function draft(
  job: Job,
  prompt: string,
  cwd: string,
  ticket: string,
  from: From,
): Promise<{ text: string; stopped: boolean }> {
  const key = draftKey(from, ticket);
  const held: { run?: string; stopped: boolean } = { stopped: stoppedEarly.delete(key) };
  drafts.set(key, held);
  try {
    return await runJob(agents, job, prompt, cwd, {
      onTicket: (run) => {
        held.run = run;
      },
      onText: (text) => {
        const piece: DraftPiece = { ticket, text };
        lume.views.post(from.instance, EVENTS.draft, piece as unknown as Json).catch(() => undefined);
      },
      cancelled: () => held.stopped,
    });
  } catch (error) {
    if (error instanceof JobFailure) {
      throw new lume.LumeError(error.code, error.message, (error.data ?? null) as Json);
    }
    throw error;
  } finally {
    drafts.delete(key);
  }
}

/** Where the repository is kept, read from the address of `origin`. */
async function remoteOf(where: Place) {
  const address = await gitio.remoteAddress(where).catch(() => null);
  return address === null ? null : parseRemote(address);
}

/** The branch here and the one a pull request from it would merge into. */
async function pullEnds(where: Place): Promise<{ branch: string; base: gitio.Base }> {
  const branch = tree?.repository.branch;
  if (!branch) fail(FAILURES.failed, "There is no branch checked out to make a pull request from.");
  const base = await gitio.baseOf(where);
  if (base === null) {
    fail(FAILURES.failed, "There is no main or master branch to make a pull request into.");
  }
  if (base.name === branch) {
    fail(FAILURES.failed, `This is ${branch} itself: a pull request is made from another branch.`);
  }
  return { branch, base };
}

// Reverting what was rejected.

interface Revert {
  readonly read: Read;
  readonly keys: string[];
  readonly patch: string;
}

async function rejected(): Promise<Revert[]> {
  const reverts: Revert[] = [];
  for (const [key, marks] of Object.entries(review.marks)) {
    const keys = Object.keys(marks).filter((hunk) => marks[hunk] === "rejected");
    if (keys.length === 0) continue;
    const entry = (tree?.files ?? []).find((file) => keyOf(file) === key);
    if (!entry) continue;
    const read = reads.get(key) ?? (await readFile(entry));
    const patch = patchOf(read.split, new Set(keys));
    if (patch !== null) reverts.push({ read, keys, patch });
  }
  return reverts;
}

async function revert(reverts: readonly Revert[]): Promise<void> {
  const where = need();
  const args = (one: Revert, check: boolean) => [
    "apply",
    "-R",
    ...(one.read.entry.staged ? ["--index"] : []),
    ...(check ? ["--check"] : []),
    "--whitespace=nowarn",
    "-",
  ];
  // All of them are tried before any is done, so a review is reverted whole or not at all.
  for (const one of reverts) {
    await git(where, args(one, true), { stdin: one.patch, failure: FAILURES.patchRejected });
  }
  for (const one of reverts) {
    await git(where, args(one, false), { stdin: one.patch, failure: FAILURES.patchRejected });
    const key = keyOf(one.read.entry);
    const marks = review.marks[key];
    if (marks) {
      for (const hunk of one.keys) delete marks[hunk];
      if (Object.keys(marks).length === 0) delete review.marks[key];
    }
  }
  saveReview();
}

/** Asks whether to revert the rejected hunks, and does it. Says how many were. */
async function applyReview(): Promise<number> {
  const reverts = await rejected();
  const hunks = reverts.reduce((sum, one) => sum + one.keys.length, 0);
  if (hunks === 0) return 0;
  const gone = reverts.filter(
    (one) => one.read.entry.untracked && one.keys.length === one.read.split.hunks.length,
  );
  const files = reverts.length;
  const message =
    `${hunks} rejected ${hunks === 1 ? "change" : "changes"} in ${files} ${
      files === 1 ? "file" : "files"
    } will be reverted in the working tree. This cannot be undone.` +
    (gone.length > 0
      ? ` ${gone.length === 1 ? "One new file" : `${gone.length} new files`} will be deleted: ${gone
          .map((one) => one.read.entry.path)
          .slice(0, 5)
          .join(", ")}.`
      : "");
  const agreed = await lume.ui.confirm("Revert rejected changes?", message.slice(0, 1000), {
    confirm: "Revert",
    danger: true,
  });
  if (!agreed) fail(FAILURES.declined, "Nothing was reverted.");
  await revert(reverts);
  return hunks;
}

// Other machines.

function machineArg(args: Args["machine"] | null): string {
  const machine = args?.machine;
  if (typeof machine !== "string" || machine === "") fail("invalid", "A machine is named.");
  return machine;
}

/** What to call a machine, by what was last heard of it. */
function machineLabel(machine: string): string {
  return (
    blocked.get(machine)?.label ??
    known.find((one) => one.machine === machine)?.label ??
    (root?.machine === machine ? root.label : undefined) ??
    machine
  );
}

/** After the user allowed a machine or signed in there: its folders are looked at again. */
async function lookAgain(machine: string): Promise<Snapshot> {
  blocked.delete(machine);
  repos.clear();
  if (problem?.machine === machine) problem = null;
  known = await findRepositories();
  return changed();
}

// The calls.

type From = { readonly view: string; readonly instance: string };
type Handler = (args: never, from: From) => unknown;

const handlers: Record<string, Handler> = {
  [CALLS.snapshot]: async () => {
    if (tree === null && problem === null) await refresh();
    return snapshot();
  },

  [CALLS.refresh]: async () => {
    roots.clear();
    if (tree === null && !pinned) await use(null);
    known = await findRepositories();
    await findAgents();
    return changed();
  },

  [CALLS.useRepository]: async (args: Args["useRepository"]) => {
    const machine = typeof args.machine === "string" && args.machine !== "" ? args.machine : undefined;
    const label = known.find((one) => one.machine !== undefined && one.machine === machine)?.label;
    const found = await rootFor(knownOf(machine, label, args.root));
    if (found === null) {
      const why = machine === undefined ? undefined : blocked.get(machine);
      if (why) fail(why.code, why.message);
      fail(FAILURES.noRepository, `${args.root} is not in a git repository.`);
    }
    pinned = true;
    await use(found);
    if (!known.some((one) => samePlace(one, found))) known = [found, ...known];
    return changed();
  },

  // Only ever on the user's press of the view's button: the window's question is raised
  // at once, and a no stands for a while.
  [CALLS.allowMachine]: async (args: Args["machine"]) => {
    const machine = machineArg(args);
    if (!(await lume.machines.allow(machine, ALLOW_REASON))) {
      fail(FAILURES.declined, `Git review was not allowed on ${machineLabel(machine)}.`);
    }
    return lookAgain(machine);
  },

  [CALLS.setFilter]: async (args: Args["filter"]) => {
    const key = (args as { key?: unknown } | null)?.key;
    if (key !== null && typeof key !== "string") fail("invalid_args", "`key` is a source's key, or null.");
    filter = key === "" ? null : key;
    // The session's first file still to review is shown.
    const source = filter === null ? undefined : sourcesNow().find((one) => one.key === filter);
    const first = source === undefined ? undefined : firstOf(source);
    if (first !== undefined) shown = { kind: "file", path: first.path, staged: first.staged };
    saveReview();
    publish();
    return snapshot();
  },

  [CALLS.startReview]: async (args: Args["startReview"]) => {
    if (args?.what !== "file" && args?.what !== "session" && args?.what !== "all") {
      fail("invalid_args", "`what` is file, session or all.");
    }
    await startReviewer(args);
    return snapshot();
  },

  [CALLS.signIn]: async (args: Args["machine"]) => {
    const machine = machineArg(args);
    if (!(await lume.machines.signIn(machine))) {
      fail(FAILURES.declined, `You did not sign in to ${machineLabel(machine)}.`);
    }
    return lookAgain(machine);
  },

  [CALLS.diff]: async (args: Args["diff"]): Promise<FileDiff> => {
    const where = need();
    if ("commit" in args) {
      const ran = await gitio.commitDiffOf(where, args.commit, args.path);
      const split = splitPatch(ran.stdout);
      const truncated = ran.truncated || ran.stdout.length > PATCH_MAX;
      return {
        path: args.path,
        staged: false,
        patch: truncated ? "" : ran.stdout,
        hunks: split.hunks.map(({ text: _text, ...hunk }) => hunk),
        binary: split.binary,
        truncated,
      };
    }
    const entry = entryOf(args.path, args.staged);
    if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
    const key = keyOf(entry);
    let read = reads.get(key);
    if (!read) {
      read = await readFile(entry);
      reads.set(key, read);
    }
    return read.diff;
  },

  [CALLS.contents]: async (args: Args["contents"] & { commit?: string }): Promise<FileSides> => {
    const where = need();
    if (args.commit !== undefined) {
      return sidesOf((await gitio.commitDiffOf(where, args.commit, args.path, true)).stdout);
    }
    const entry = entryOf(args.path, args.staged);
    if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
    const ran = await gitio.diffOf(where, entry, true);
    if (ran.truncated) fail("too_large", `${args.path} is too large to show whole.`);
    return sidesOf(ran.stdout);
  },

  [CALLS.show]: async (args: { shown: Shown }, from) => {
    shown = args.shown;
    saveReview();
    publish();
    // Chosen in the panel: the view that shows it is brought up.
    if (from.view !== VIEWS.review && shown.kind !== "none") {
      await lume.ui.openView(VIEWS.review, { reuse: true });
    }
    return null;
  },

  [CALLS.stage]: async (args: Args["paths"]) => {
    const where = need();
    if (args.paths === "all") await git(where, ["add", "-A"]);
    else if (args.paths.length > 0) await git(where, ["add", "-A", "--", ...args.paths]);
    return changed();
  },

  [CALLS.unstage]: async (args: Args["paths"]) => {
    const where = need();
    const paths = args.paths === "all" ? [] : args.paths;
    if (args.paths !== "all" && paths.length === 0) return snapshot();
    // Before the first commit there is no HEAD to reset to.
    if (tree?.repository.head === null) {
      await git(where, ["rm", "--cached", "-r", "-q", "--", ...(paths.length > 0 ? paths : ["."])]);
    } else {
      await git(where, ["reset", "-q", "HEAD", "--", ...(paths.length > 0 ? paths : ["."])]);
    }
    return changed();
  },

  [CALLS.stageHunk]: (args: Args["hunk"]) => hunkToIndex(args, false),
  [CALLS.unstageHunk]: (args: Args["hunk"]) => hunkToIndex(args, true),

  [CALLS.mark]: (args: Args["mark"]) => {
    const set = (key: string, hunks: readonly string[]) => {
      const marks = (review.marks[key] ??= {});
      for (const hunk of hunks) {
        if (args.mark === null) delete marks[hunk];
        else marks[hunk] = args.mark;
      }
      if (Object.keys(marks).length === 0) delete review.marks[key];
    };
    if (args.keys === "all") {
      for (const [key, read] of reads) {
        set(
          key,
          read.split.hunks.map((hunk) => hunk.key),
        );
      }
    } else if (args.path !== undefined) {
      set(markKey(args.path, args.staged ?? false), args.keys);
    }
    saveReview();
    publish();
    return null;
  },

  [CALLS.note]: (args: Args["note"]) => {
    if (args.op === "add") {
      const text = args.note.text.trim();
      if (text === "") fail("invalid", "A note says something.");
      const { to: _to, ...given } = args.note;
      const to = recipientOf(args.note.to);
      const id = `n${Date.now().toString(36)}${nextNote++}`;
      review.notes.push({
        ...given,
        text: text.slice(0, 4000),
        quote: args.note.quote.slice(0, 2000),
        id,
        ...(to === undefined ? {} : { to }),
        sent: false,
        resolved: false,
        time: now(),
      });
      saveReview();
      publish();
      return { id };
    } else if (args.op === "to") {
      const to = recipientOf(args.to);
      review.notes = review.notes.map((note) => {
        if (note.id !== args.id || note.sent) return note;
        const { to: _was, ...rest } = note;
        return to === undefined ? rest : { ...rest, to };
      });
    } else if (args.op === "delete") {
      review.notes = review.notes.filter((note) => note.id !== args.id);
    } else {
      review.notes = review.notes.map((note) => {
        if (note.id !== args.id) return note;
        return args.op === "edit"
          ? { ...note, text: args.text.trim().slice(0, 4000), kind: args.kind }
          : { ...note, resolved: args.resolved };
      });
    }
    saveReview();
    publish();
    return null;
  },

  [CALLS.apply]: async () => {
    const reverted = await applyReview();
    await changed();
    return { reverted };
  },

  [CALLS.send]: async (args: Args["send"] | null): Promise<SendAnswer> => {
    await findAgents();
    const pending = review.notes.filter((note) => !note.sent && !note.resolved);
    const reverts = await rejected();
    if (pending.length === 0 && reverts.length === 0) {
      fail("invalid", "There is nothing to send: no pending notes and no rejected changes.");
    }
    const grouped = groupNotes(
      pending,
      reach,
      defaultRecipient(root, reach),
      reverts.length > 0,
      recipientOf(args?.to),
    );
    if (grouped.groups.length === 0) {
      fail(
        FAILURES.noAgent,
        "There is nobody to send the review to: no agent session is open, and no profile is chosen for reviews.",
      );
    }
    const hunks = reverts.map((one) => ({
      path: one.read.entry.path,
      hunks: one.read.split.hunks.filter((hunk) => one.keys.includes(hunk.key)),
    }));
    const went = await deliverAll(
      grouped.groups,
      (group) =>
        sendToAgent(
          group.to,
          reviewText(tree?.repository ?? null, group.notes, group.rejected ? hunks : []),
        ),
      (error) => error instanceof lume.LumeError && error.code === FAILURES.declined,
    );
    // Only what went is marked: a note nobody took stays pending.
    const sentTo = new Map<string, string>();
    for (const one of went) {
      if (one.went !== "sent") continue;
      for (const note of one.group.notes) sentTo.set(note.id, one.group.label);
    }
    if (sentTo.size > 0) {
      review.notes = review.notes.map((note) => {
        const label = sentTo.get(note.id);
        return label === undefined ? note : { ...note, sent: true, sentTo: label };
      });
      saveReview();
      publish();
    }
    const delivered = went.filter((one) => one.went === "sent");
    if (delivered.length === 0) {
      const first = went.find((one) => one.went !== "skipped");
      if (first?.went === "declined") fail(FAILURES.declined, "Nothing was sent.");
      fail(FAILURES.failed, first?.why ?? "The review could not be sent.");
    }
    // The agent was told they are reverted; now they are, if the user agrees.
    let reverted = 0;
    if (delivered.some((one) => one.group.rejected)) {
      try {
        reverted = await applyReview();
      } catch (error) {
        if (!(error instanceof lume.LumeError) || error.code !== FAILURES.declined) throw error;
      }
      await changed();
    }
    return {
      notes: sentTo.size,
      reverted,
      sent: delivered.map((one) => ({ label: one.group.label, notes: one.group.notes.length })),
      unsent: [
        ...went
          .filter((one) => one.went !== "sent")
          .map((one) => ({
            label: one.group.label,
            notes: one.group.notes.length,
            why: one.why ?? "not sent",
          })),
        ...(grouped.left.length > 0
          ? [{ label: "nobody", notes: grouped.left.length, why: "nobody to send to" }]
          : []),
      ],
      moved: grouped.moved,
    };
  },

  [CALLS.askToFix]: async (args: Args["askToFix"]) => {
    await findAgents();
    const note = review.notes.find((one) => one.id === args.id);
    if (!note) fail("not_found", "That note is gone.");
    const usual = defaultRecipient(root, reach);
    let to = recipientOf(args.to) ?? note.to ?? usual;
    // Whom it was for is gone: whoever a review goes to takes it.
    if (to !== null && !reachable(to, reach)) to = usual;
    if (to === null || !reachable(to, reach)) {
      fail(FAILURES.noAgent, "There is nobody to send the note to: no agent session is open.");
    }
    const label = labelOf(to, reach);
    await sendToAgent(to, noteText(tree?.repository ?? null, note));
    review.notes = review.notes.map((one) =>
      one.id === note.id ? { ...one, to, sent: true, sentTo: label } : one,
    );
    saveReview();
    publish();
    return { label };
  },

  [CALLS.commit]: async (args: Args["commit"]) => {
    const where = need();
    const message = args.message.trim();
    const staged = (tree?.files ?? []).some((file) => file.staged);
    if (message === "" && !args.amend) fail(FAILURES.nothingToCommit, "Write a message first.");
    if (!staged && !args.amend) fail(FAILURES.nothingToCommit, "Nothing is staged to commit.");
    const how = ["commit", "-q", ...(args.amend ? ["--amend"] : [])];
    if (message === "") await git(where, [...how, "--no-edit"]);
    else await git(where, [...how, "-F", "-"], { stdin: `${message}\n` });
    if (args.push) await pushNow(where, false);
    return changed();
  },

  [CALLS.undoCommit]: async () => {
    const where = need();
    const agreed = await lume.ui.confirm(
      "Undo the last commit?",
      "The commit is taken back and what it changed stays staged. If it was pushed already, the branch here will be behind the one on the server.",
      { confirm: "Undo commit" },
    );
    if (!agreed) fail(FAILURES.declined, "The commit was kept.");
    await git(where, ["reset", "--soft", "HEAD~1"]);
    return changed();
  },

  [CALLS.push]: async (args: Args["push"]) => {
    const where = need();
    if (args.force) {
      const agreed = await lume.ui.confirm(
        "Force push?",
        "The branch on the server is replaced by the one here, unless someone pushed to it since you last fetched.",
        { confirm: "Force push", danger: true },
      );
      if (!agreed) fail(FAILURES.declined, "Nothing was pushed.");
    }
    await pushNow(where, args.force === true);
    return changed();
  },

  [CALLS.pull]: async () => {
    await git(need(), ["pull", "--ff-only"], { remote: true });
    return changed();
  },

  [CALLS.fetch]: async () => {
    await git(need(), ["fetch", "--all", "--prune", "-q"], { remote: true });
    return changed();
  },

  [CALLS.branches]: () => gitio.branches(need()),

  [CALLS.switchBranch]: async (args: { name: string; create?: boolean; remote?: boolean }) => {
    const where = need();
    if (args.create) await git(where, ["switch", "-q", "-c", args.name]);
    else if (args.remote) await git(where, ["switch", "-q", "--track", args.name]);
    else await git(where, ["switch", "-q", args.name]);
    return changed();
  },

  [CALLS.stash]: async (args: Args["stash"]) => {
    const message = args.message?.trim() ?? "";
    await git(need(), [
      "stash",
      "push",
      "-q",
      "--include-untracked",
      ...(args.staged ? ["--staged"] : []),
      ...(message === "" ? [] : ["-m", message]),
    ]);
    return changed();
  },

  [CALLS.stashAct]: async (args: Args["stashAct"]) => {
    const where = need();
    const ref = `stash@{${args.index}}`;
    if (args.act === "drop") {
      const agreed = await lume.ui.confirm(
        "Drop this stash?",
        "What it holds is thrown away. This cannot be undone.",
        { confirm: "Drop", danger: true },
      );
      if (!agreed) fail(FAILURES.declined, "The stash was kept.");
    }
    await git(where, ["stash", args.act, "-q", ref]);
    return changed();
  },

  // Git writes the history straight to the view that asked: the commits are not read
  // here, only handed on.
  [CALLS.history]: async (args: Args["history"], from: From): Promise<HistoryStream> => {
    const skip = Math.max(0, Math.floor(args.skip ?? 0));
    const limit = Math.min(Math.max(1, Math.floor(args.limit ?? HISTORY_PAGE)), HISTORY_MAX);
    const child = await gitio.historyLog(need(), skip, limit);
    // Nothing is written to it, and what it complains of is not read.
    lume.streams.close(child.stdin).catch(() => undefined);
    lume.streams.close(child.stderr).catch(() => undefined);
    lume.process.wait(child.process).catch(() => undefined);
    try {
      return { grant: await lume.streams.grantToView(from.instance, child.stdout) };
    } catch (error) {
      lume.process.kill(child.process).catch(() => undefined);
      throw error;
    }
  },

  [CALLS.commitFiles]: (args: { hash: string }) => gitio.commitFiles(need(), args.hash),

  [CALLS.setDisplay]: (args: { display: Display }) => {
    display = { ...DISPLAY_DEFAULT, ...args.display };
    lume.kv.set("display", display as unknown as Json).catch(() => undefined);
    publish();
    return null;
  },

  [CALLS.draftCommit]: async (args: { ticket: string }, from: From): Promise<Drafted> => {
    const cwd = folderHere("an agent cannot write its commit message.");
    const where = need();
    if (!(tree?.files ?? []).some((file) => file.staged)) {
      fail(FAILURES.nothingToCommit, "Stage a change first.");
    }
    const [changes, subjects] = await Promise.all([
      gitio.changesOf(where, ["--cached"]),
      gitio.lastSubjects(where, 8),
    ]);
    const ran = await draft("commit", commitPrompt(changes, subjects), cwd, args.ticket, from);
    return { message: tidyMessage(ran.text), stopped: ran.stopped };
  },

  [CALLS.draftPull]: async (args: { ticket: string }, from: From): Promise<PullDraft> => {
    // Asked before the branch is pushed for it.
    const cwd = folderHere("an agent cannot write its pull request.");
    const where = need();
    const { branch, base } = await pullEnds(where);
    // The page compares what is on the server, so the branch goes there first.
    if (tree?.repository.upstream === null || (tree?.repository.ahead ?? 0) > 0) {
      await pushNow(where, false);
      await changed();
    }
    const [changes, commits, remote] = await Promise.all([
      gitio.changesOf(where, gitio.commits(`${base.ref}...HEAD`)),
      gitio.commitsText(where, gitio.commits(`${base.ref}..HEAD`)),
      remoteOf(where),
    ]);
    if (changes.patch.trim() === "" && changes.stat.trim() === "") {
      fail(FAILURES.failed, `${branch} has nothing that ${base.name} lacks.`);
    }
    const ran = await draft(
      "pr",
      pullPrompt(branch, base.name, commits, changes),
      cwd,
      args.ticket,
      from,
    );
    return {
      ...splitAnswer(ran.text),
      stopped: ran.stopped,
      base: base.name,
      branch,
      canOpen: canOpen(remote),
    };
  },

  [CALLS.cancelDraft]: (args: Args["cancelDraft"], from: From) => {
    const key = draftKey(from, String(args.ticket));
    const held = drafts.get(key);
    if (!held) {
      // Git is still being read for it, or it is over; the first is stopped as it starts.
      if (stoppedEarly.size > 32) stoppedEarly.clear();
      stoppedEarly.add(key);
      return null;
    }
    held.stopped = true;
    // The run is asked after with a call that waits; this one ends the wait.
    if (held.run !== undefined) {
      agents("result", { ticket: held.run, after: 0, cancel: true }).catch(() => undefined);
    }
    return null;
  },

  [CALLS.copy]: async (args: Args["copy"]) => {
    await lume.clipboard.write(String(args.text ?? ""));
    return null;
  },

  [CALLS.openPull]: async (args: Args["openPull"]): Promise<Opened> => {
    const where = need();
    const { branch, base } = await pullEnds(where);
    const remote = await remoteOf(where);
    if (!canOpen(remote)) {
      fail(FAILURES.failed, "This repository's remote is not on GitHub.");
    }
    const title = String(args.title ?? "").trim();
    const body = String(args.body ?? "").trim();
    const page = compareUrl(remote, base.name, branch, title, body);
    // What the address cannot carry is left on the clipboard, to be pasted there.
    if (page.carried === "title" && body !== "") await lume.clipboard.write(body);
    if (page.carried === "none" && `${title}${body}` !== "") {
      await lume.clipboard.write(body === "" ? title : `${title}\n\n${body}`);
    }
    await lume.commands.execute("lume.app.open", { uri: page.url });
    return { carried: page.carried };
  },
};

async function pushNow(where: Place, force: boolean): Promise<void> {
  const branch = tree?.repository.branch;
  if (!branch) fail(FAILURES.failed, "There is no branch checked out to push.");
  const args = ["push", "-q", ...(force ? ["--force-with-lease"] : [])];
  // A branch that is pushed for the first time is given the server's as its upstream.
  if (tree?.repository.upstream === null) args.push("-u", "origin", branch);
  await git(where, args, { remote: true });
}

/** Stages some hunks of a file, or takes them out of what is staged. */
async function hunkToIndex(args: Args["hunk"], out: boolean): Promise<Snapshot> {
  const where = need();
  const entry = entryOf(args.path, args.staged);
  if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
  // A file git does not know yet is staged whole: it has one hunk.
  if (entry.untracked) {
    await git(where, ["add", "--", entry.path]);
    return changed();
  }
  const read = reads.get(keyOf(entry)) ?? (await readFile(entry));
  const patch = patchOf(read.split, new Set(args.keys));
  if (patch === null) fail("not_found", "Those changes are not there any more.");
  await git(where, ["apply", "--cached", ...(out ? ["-R"] : []), "--whitespace=nowarn", "-"], {
    stdin: patch,
    failure: FAILURES.patchRejected,
  });
  return changed();
}

for (const [name, handler] of Object.entries(handlers)) {
  const plain = handler as (args: Json, from: From) => unknown;
  if (!SLOW.includes(name)) {
    lume.views.handle(name, plain);
    continue;
  }
  // A slow call answers at once; the view that made it hears how it went.
  lume.views.handle(name, (args: Json, from: From) => {
    const ticket = String((args as { ticket?: unknown } | null)?.ticket ?? "");
    const tell = (outcome: Outcome) => {
      lume.views
        .post(from.instance, EVENTS.outcome, outcome as unknown as Json)
        .catch(() => undefined);
    };
    Promise.resolve()
      .then(() => plain(args, from))
      .then(
        (answer) => tell({ ticket, ok: true, answer: answer ?? null }),
        (error: unknown) =>
          tell({
            ticket,
            ok: false,
            code: error instanceof lume.LumeError ? String(error.code) : "failed",
            message: error instanceof Error ? error.message : String(error),
            data: error instanceof lume.LumeError ? error.data : null,
          }),
      );
    return { started: true };
  });
}

// When to read.

/** How many readings of the tree go by between looks for agents. */
const AGENTS_EVERY = 5;
let ticks = 0;

function tick(): void {
  ticks += 1;
  if (ticks % AGENTS_EVERY === 0) {
    void readSessions();
    const before = JSON.stringify([canSend, reach]);
    void findAgents().then(() => {
      if (JSON.stringify([canSend, reach]) !== before) publish();
    });
  }
  void refresh();
}

/** How long to the next reading: longer for a repository on another machine. */
function period(): number {
  return root?.machine === undefined ? POLL_MS : POLL_ELSEWHERE_MS;
}

function following(): void {
  if (open > 0 && poll === null) {
    poll = lume.timers.setTimeout(() => {
      poll = null;
      tick();
      following();
    }, period());
  } else if (open === 0 && poll !== null) {
    lume.timers.clearTimeout(poll);
    poll = null;
  }
}

lume.views.onOpen(() => {
  open += 1;
  following();
  reviewChanged();
  void readSessions();
  void findAgents().then(() => refresh());
});

lume.views.onClose(() => {
  open = Math.max(0, open - 1);
  following();
  reviewChanged();
});

/** A terminal did something: what it did may have changed the tree. */
function soon(): void {
  if (settle !== null) lume.timers.clearTimeout(settle);
  settle = lume.timers.setTimeout(() => {
    settle = null;
    void refresh();
  }, SETTLE_MS);
}

/** Where each session was last said to be, so that a place said again is not news. */
const placeOfSession = new Map<string, string>();

/** A terminal went into a folder: the repository it is in is the one that is followed. */
function follow(folder: Known): void {
  void rootFor(folder).then(async (found) => {
    if (found === null) {
      // A machine that could not be looked at says so, with its button.
      if (folder.machine !== undefined && blocked.has(folder.machine)) publish();
      return;
    }
    if (!known.some((one) => samePlace(one, found))) known = [...known, found];
    // The repository the user last went into is the one that is followed.
    if (!pinned && !samePlace(found, root)) {
      await use(found);
      await refresh(true);
    }
  });
}

lume.sessions.onEvent((report) => {
  let moved = false;
  if (report.kind === "cwd") {
    // A session of this machine says where it is as an address: `{ url }`.
    const folder = reportedFolder(report.details);
    if (folder !== null) {
      placeOfSession.delete(report.session);
      follow({ root: folder });
      moved = true;
    }
  } else if (report.kind === "place") {
    // One of another machine says it again with every change of its state.
    const there = reportedPlace(report.details);
    const key = there === null ? "" : placeKey(there);
    if (there !== null && placeOfSession.get(report.session) !== key) {
      placeOfSession.set(report.session, key);
      follow(there);
      moved = true;
    }
  } else if (report.kind === "exit") {
    placeOfSession.delete(report.session);
  }
  if (moved || report.kind === "command_finished") soon();
});

lume.workspace.onChange(() => {
  pinned = false;
  roots.clear();
  blocked.clear();
  root = null;
  tree = null;
  void refresh(true);
});

// The button in the top bar, and the palette: the diff, and with something changed, the
// changed files and the history beside it. What the button counted may be older than
// the repository, and the code may only now have started: the tree is read first.
lume.commands.register("open", async () => {
  await lume.ui.openView(VIEWS.review, { reuse: true });
  await refresh();
  if ((tree?.files.length ?? 0) > 0) await showChanges();
});

lume.commands.register("refresh", async () => {
  await refresh(true);
});

// What other plugins are told: the state of any repository, and a branch's pull request.

/** How long `gh` may take on this machine, and on another. */
const GH_MS = 15_000;
const GH_ELSEWHERE_MS = 30_000;

const repos = new Repos({
  git: (at, args, accept) => git(at, args, accept === undefined ? {} : { accept }),
  gh: async (at, args) => {
    const ran = await lume.process.run("gh", [...args], {
      cwd: at.root,
      ...(at.machine === undefined ? {} : { machine: at.machine }),
      env: { GH_PROMPT_DISABLED: "1", NO_COLOR: "1", GH_NO_UPDATE_NOTIFIER: "1" },
      maxOutput: 64 * 1024,
      timeoutMs: at.machine === undefined ? GH_MS : GH_ELSEWHERE_MS,
    });
    return { stdout: ran.stdout, stderr: ran.stderr, code: ran.timedOut ? null : (ran.code ?? null) };
  },
  now: () => Date.now(),
});

let statusRevision = 0;
let statusTold: number | null = null;

/** The followed repository changed: what was read of it is let go, and listeners are told. */
function statusChanged(at: Place): void {
  repos.forget(at);
  statusRevision += 1;
  if (statusTold !== null) return;
  statusTold = lume.timers.setTimeout(() => {
    statusTold = null;
    lume.services.notify("status", { revision: statusRevision }).catch(() => undefined);
  }, 100);
}

/** The places a call names, each a folder with the machine it is on where that is another. */
function placesOf(args: Json, withBranch: boolean): (Known & { branch: string })[] {
  const list = (args as { places?: unknown } | null)?.places;
  if (!Array.isArray(list)) fail("invalid_args", "`places` is a list of `{machine?, root}`.");
  if (list.length > 200) fail("invalid_args", "At most 200 places are asked of at once.");
  return list.map((one: unknown) => {
    const told = (one ?? {}) as Record<string, unknown>;
    const folder = told["root"];
    const machine = told["machine"];
    const branch = told["branch"];
    if (typeof folder !== "string" || folder === "") fail("invalid_args", "Each place needs a `root`.");
    if (machine !== undefined && (typeof machine !== "string" || machine === "")) {
      fail("invalid_args", "A place's `machine` is a machine's id.");
    }
    if (withBranch && (typeof branch !== "string" || branch === "")) {
      fail("invalid_args", "Each place needs the `branch` whose pull request is wanted.");
    }
    const label = typeof told["label"] === "string" ? told["label"] : undefined;
    return {
      root: folder,
      ...(machine === undefined ? {} : { machine, label: label ?? machine }),
      branch: typeof branch === "string" ? branch : "",
    };
  });
}

lume.services.export("status", async (args) =>
  (await repos.status(placesOf(args, false).map(({ branch: _branch, ...place }) => place))) as unknown as never,
);

lume.services.export("pull", async (args) => {
  const asks = placesOf(args, true);
  if (!askPulls) return asks.map(() => null) as unknown as never;
  return (await repos.pull(asks)) as unknown as never;
});

lume.services.export("reviewers", () => reviewers as unknown as never);

lume.services.export("review.state", async () => (await reviewState()) as unknown as never);

lume.services.export("review.open", async (args) => {
  const told = (args ?? {}) as { session?: unknown; path?: unknown };
  if (told.session !== undefined && told.session !== null && typeof told.session !== "string") {
    fail("invalid_args", "`session` is a source's key, or null for every file.");
  }
  if (told.path !== undefined && told.path !== null && typeof told.path !== "string") {
    fail("invalid_args", "`path` is a path of the repository.");
  }
  await openReview(
    typeof told.session === "string" && told.session !== "" ? told.session : null,
    typeof told.path === "string" && told.path !== "" ? told.path : null,
  );
  return null;
});

// Another plugin's row may show that git can't run on a machine. Its press lets it: the
// window asks the user, as it does for this plugin's own buttons.
lume.services.export("machine.unblock", async (args) => {
  const told = (args ?? {}) as { machine?: unknown; how?: unknown };
  if (typeof told.machine !== "string" || told.machine === "") {
    fail("invalid_args", "`machine` is a machine's id.");
  }
  if (told.how !== "allow" && told.how !== "sign-in") {
    fail("invalid_args", "`how` is `allow` or `sign-in`.");
  }
  const machine = told.machine;
  if (told.how === "allow") {
    if (!(await lume.machines.allow(machine, ALLOW_REASON))) {
      fail(FAILURES.declined, `Git review was not allowed on ${machineLabel(machine)}.`);
    }
  } else if (!(await lume.machines.signIn(machine))) {
    fail(FAILURES.declined, `You did not sign in to ${machineLabel(machine)}.`);
  }
  await lookAgain(machine);
  return null;
});

lume.commands.register("cli-review", async (args) => (await reviewVerb(agents, args)) as never);

void (async () => {
  const kept = (await lume.kv.get("display").catch(() => null)) as Partial<Display> | null;
  if (kept && typeof kept === "object") display = { ...DISPLAY_DEFAULT, ...kept };
  // A view whose opening started this code was not heard opening.
  const instances = await Promise.all(
    Object.values(VIEWS).map((view) =>
      Promise.resolve()
        .then(() => lume.views.instances(view))
        .catch(() => []),
    ),
  );
  const already = instances.reduce((sum, list) => sum + list.length, 0);
  if (already > open) {
    open = already;
    following();
  }
  await loadReviewers();
  await readSessions();
  await refresh();
})();
