/**
 * What the plugin's code and its views say to each other, written once for both: the
 * names of the calls and the events, the shapes that travel, and the plugin's own
 * kinds of failure.
 */

/** The calls a view makes of the plugin's code, by name. */
export const CALLS = {
  /** Everything a view shows of the repository: `Snapshot`. */
  snapshot: "snapshot",
  /** Reads the repository again now. */
  refresh: "refresh",
  /** Follows another of the repositories that are known. */
  useRepository: "use-repository",
  /** One file's changes, as a patch with its hunks: `FileDiff`. */
  diff: "diff",
  /** Both sides of a file whole, for showing the lines around a change. */
  contents: "contents",
  /** Shows a file (or a commit) in the review view, opening the view if need be. */
  show: "show",
  stage: "stage",
  unstage: "unstage",
  stageHunk: "stage-hunk",
  unstageHunk: "unstage-hunk",
  /** Marks hunks accepted or rejected, or takes the marks away. */
  mark: "mark",
  /** A note on a line is added, changed, resolved or deleted. */
  note: "note",
  /** Reverts the rejected hunks in the working tree, after the user agreed. */
  apply: "apply",
  /** Sends each pending note to whom it is for, then reverts the rejected hunks. */
  send: "send",
  /** Sends one note alone to whom it is for, or to someone named. */
  askToFix: "ask-to-fix",
  commit: "commit",
  undoCommit: "undo-commit",
  push: "push",
  pull: "pull",
  fetch: "fetch",
  branches: "branches",
  switchBranch: "switch-branch",
  stash: "stash",
  stashAct: "stash-act",
  /** A stretch of the history, as git writes it: a `HistoryStream`. */
  history: "history",
  /** The files a commit changed: `FileEntry[]`. */
  commitFiles: "commit-files",
  /** What the views keep of how the user likes diffs shown. */
  setDisplay: "set-display",
  /** Has an agent write the commit message from what is staged: a `Drafted`. */
  draftCommit: "draft-commit",
  /** Pushes the branch and has an agent write a pull request for it: a `PullDraft`. */
  draftPull: "draft-pull",
  /** Stops a draft that is being written, by the ticket it was asked with. */
  cancelDraft: "cancel-draft",
  /** Puts text on the clipboard. */
  copy: "copy",
  /** Opens the page a pull request is made on, with what was written: an `Opened`. */
  openPull: "open-pull",
  /** Asks the user to let git be run on another machine: `{ machine }`. */
  allowMachine: "allow-machine",
  /** Has the user sign in to another machine that wants them to: `{ machine }`. */
  signIn: "sign-in",
  /** Filters the files to one source's, by its key, or shows every file again: `{ key }`. */
  setFilter: "set-filter",
  /** Has another agent review some files, in a chat of its own: `Args["startReview"]`. */
  startReview: "start-review",
} as const;

/** The events the plugin's code sends its views. */
export const EVENTS = {
  /** The repository, its files, the marks or the notes changed: a new `Snapshot`. */
  snapshot: "snapshot",
  /** One of the calls that take their time is over: an `Outcome`. */
  outcome: "outcome",
  /** More of a draft that is being written: a `DraftPiece`. */
  draft: "draft",
} as const;

/**
 * The calls that may take longer than a view may wait for an answer: those that go to
 * a server, and those the user is asked about first. They answer at once, and how
 * they went comes as an `outcome` event with the ticket the view gave.
 */
export const SLOW: readonly string[] = [
  CALLS.apply,
  CALLS.send,
  CALLS.askToFix,
  CALLS.commit,
  CALLS.undoCommit,
  CALLS.push,
  CALLS.pull,
  CALLS.fetch,
  CALLS.stashAct,
  CALLS.draftCommit,
  CALLS.draftPull,
  CALLS.allowMachine,
  CALLS.signIn,
];

/** The kinds of work an agent does here, as the agents plugin names them. */
export type Job = "review" | "commit" | "pr";

/** What the agents plugin's settings call each. */
export const JOB_LABELS: Readonly<Record<Job, string>> = {
  review: "Git review",
  commit: "Commit messages",
  pr: "PR descriptions",
};

/** More of a draft, for the view that asked for it with `ticket`. */
export interface DraftPiece {
  readonly ticket: string;
  readonly text: string;
}

/** A commit message an agent wrote. */
export interface Drafted {
  readonly message: string;
  /** The user stopped it: this is what had come by then. */
  readonly stopped: boolean;
}

/** Where a repository is kept, read from the address of its remote. */
export interface Remote {
  readonly host: string;
  readonly owner: string;
  readonly repo: string;
}

/** A pull request an agent wrote, and what it would merge. */
export interface PullDraft {
  readonly title: string;
  readonly body: string;
  readonly stopped: boolean;
  /** The branch it would merge into, and the one it is made from. */
  readonly base: string;
  readonly branch: string;
  /** Whether the remote is one whose page for a new pull request is known. */
  readonly canOpen: boolean;
}

/** How much of a pull request's text the address of its page could carry. */
export interface Opened {
  readonly carried: "all" | "title" | "none";
}

/** How a slow call went. */
export type Outcome =
  | { readonly ticket: string; readonly ok: true; readonly answer: unknown }
  | {
      readonly ticket: string;
      readonly ok: false;
      readonly code: string;
      readonly message: string;
      readonly data: unknown;
    };

/** The plugin's views, by the names the manifest gives them. */
export const VIEWS = { review: "review", changes: "changes" } as const;

/**
 * The plugin's own kinds of failure. Its code throws them as a `LumeError` with one of
 * these codes; a view finds the code on the error it catches.
 */
export const FAILURES = {
  /** No folder that is known is inside a git repository. */
  noRepository: "git.no-repository",
  /** Git is not installed, or could not be run. */
  noGit: "git.unavailable",
  /** Git ran and failed; `data` is a `GitFailure`. */
  failed: "git.failed",
  /** A patch did not apply, as when the file changed under it; `data` too. */
  patchRejected: "git.patch-rejected",
  /** There is nothing to commit, or no message. */
  nothingToCommit: "git.nothing-to-commit",
  /** The user said no when asked. */
  declined: "git.declined",
  /** No agents plugin is installed, or no agent is running. */
  noAgent: "git.no-agent",
  /** No profile is chosen for this kind of work; `data` is `{ job }`. */
  jobOff: "git.job-off",
  /**
   * The user has not let git be run on the machine the repository is on. This and the
   * kinds below that are of another machine have a `MachineFailure` as `data`.
   */
  notAllowed: "git.not-allowed",
  /** The machine wants the user to sign in before anything can be run there. */
  signIn: "git.sign-in",
  /** No session is on the machine any more, or it cannot be reached. */
  notConnected: "git.not-connected",
  /** The repository's folder is not there any more. */
  folderGone: "git.folder-gone",
  /** What was asked for needs an agent, and agents run on this machine alone. */
  elsewhere: "git.elsewhere",
} as const;

/** What a failure that is of another machine says of it. */
export interface MachineFailure {
  readonly machine: string;
  readonly label: string;
}

/**
 * Where a repository is: its top folder, on this machine or on another. A folder of
 * another machine is a path of that machine's, and nothing here can read it.
 */
export interface Place {
  /** The machine, by the id Lume gives it; this one if left out. */
  readonly machine?: string;
  readonly root: string;
}

/** A repository that is known, with what to call the machine it is on. */
export interface Known extends Place {
  /** What to call its machine, where that is another. */
  readonly label?: string;
}

/** Whether two places are the same repository. */
export function samePlace(a: Place | null | undefined, b: Place | null | undefined): boolean {
  if (!a || !b) return false;
  return (a.machine ?? "") === (b.machine ?? "") && a.root === b.root;
}

/** A machine where repositories could not be looked for, and why. */
export interface Blocked extends MachineFailure {
  /** One of the kinds of failure above. */
  readonly code: string;
  readonly message: string;
}

/** What a failure of `git.failed` or `git.patch-rejected` says of itself. */
export interface GitFailure {
  readonly command: string;
  readonly stderr: string;
  readonly code: number | null;
}

/** How a file differs, as git's one letter for it. */
export type StatusLetter = "M" | "A" | "D" | "R" | "C" | "U" | "?" | "T";

/** One changed file. A file changed both in the index and in the tree is two of them. */
export interface FileEntry {
  /** Its path in the repository, with `/`. */
  readonly path: string;
  /** The path it had, for one that was renamed or copied. */
  readonly from?: string;
  readonly status: StatusLetter;
  /** Whether this is what is staged of it (the index against HEAD) or what is not. */
  readonly staged: boolean;
  /** Not known to git at all. */
  readonly untracked: boolean;
  readonly conflicted: boolean;
  readonly added: number;
  readonly removed: number;
  readonly binary: boolean;
}

export interface Stash {
  /** `stash@{0}`. */
  readonly ref: string;
  readonly index: number;
  readonly message: string;
  /** Seconds since 1970. */
  readonly time: number;
}

export interface RepositoryInfo {
  /** Its top folder, as a path of the machine it is on. */
  readonly root: string;
  /** That machine, where it is another: its id and what to call it. */
  readonly machine?: string;
  readonly machineLabel?: string;
  readonly name: string;
  /** The branch that is checked out; none when HEAD is detached. */
  readonly branch: string | null;
  /** The commit HEAD is at, shortened; none in a repository with no commit. */
  readonly head: string | null;
  readonly upstream: string | null;
  readonly ahead: number;
  readonly behind: number;
  /** A merge, rebase, cherry-pick or revert that is under way. */
  readonly operation: string | null;
}

/** The kinds a note can be. */
export type NoteKind = "change" | "question" | "nit";

/** A note the user left on a line of a file. */
export interface Note {
  readonly id: string;
  readonly path: string;
  /** Whether the file's entry was the staged one. */
  readonly staged: boolean;
  /** The side of the diff the line is on, and its number there. */
  readonly side: "additions" | "deletions";
  readonly line: number;
  /** The last line, for a note on several. */
  readonly endLine?: number;
  readonly kind: NoteKind;
  readonly text: string;
  /** The line's own text when the note was written, quoted to the agent. */
  readonly quote: string;
  /** Whom it is for. One that names nobody goes to whoever a review goes to by default. */
  readonly to?: Recipient;
  /** Pending until it was sent to an agent. */
  readonly sent: boolean;
  /** Who it was sent to. */
  readonly sentTo?: string;
  readonly resolved: boolean;
  /** Seconds since 1970. */
  readonly time: number;
  /** For a reviewer's finding: which reviewer, and what to call it. Left out for the user's own. */
  readonly from?: { readonly reviewer: string; readonly label: string };
}

/** An agent asked to review some files, in a chat of its own. */
export interface Reviewer {
  readonly id: string;
  /** The pane of its chat, and the chat's key once the agents plugin lists it. */
  readonly pane: string;
  readonly key?: string;
  /** The agent, by the name the agents plugin knows it by, and what to call it. */
  readonly agent: string;
  readonly label: string;
  /** "Review: …", what it was asked to review. */
  readonly title: string;
  /** The source whose files it reviews, by key, where it reviews one session's; else null. */
  readonly source: string | null;
  readonly files: readonly string[];
  /** Reviewing, done with its findings on the lines, or done with none that could be read. */
  readonly state: "work" | "done" | "failed";
  readonly findings: number;
  /** The file of its first finding. */
  readonly first?: string;
  /** When it was asked, in milliseconds since 1970. */
  readonly at: number;
  /** The repository: its top folder, and its machine where that is another. */
  readonly root: string;
  readonly machine?: string;
}

/** What a view gives of a note it adds. */
export type NewNote = Pick<
  Note,
  "path" | "staged" | "side" | "line" | "endLine" | "kind" | "text" | "quote" | "to"
>;

/** What the user decided of a hunk. */
export type Mark = "accepted" | "rejected";

/** Whom a note is for: an agent session that is open, or a new one started for it. */
export type Recipient =
  | { readonly kind: "session"; readonly pane: string }
  | { readonly kind: "new"; readonly profile?: string; readonly agent?: string };

/** An agent session that is open, in a terminal or as a chat. */
export interface Target {
  readonly id: string;
  readonly pane: string;
  readonly kind: "terminal" | "chat";
  /** Which agent it is, by the name the agents plugin knows it by, where it is one. */
  readonly agent?: string;
  /** The agent's name, or its program's. */
  readonly label: string;
  readonly title: string;
  /** Its folder, as a path of this machine. */
  readonly cwd?: string;
  /** Where it is, if that is another machine: the machine, and the folder there. */
  readonly place?: { readonly machine: string; readonly label: string; readonly folder?: string };
  /** A chat whose agent is in the middle of a turn. */
  readonly busy?: boolean;
}

/** Something a new session can be started with: a profile, or an agent as it is. */
export interface Start {
  readonly profile?: string;
  readonly agent: string;
  readonly label: string;
}

/** The profile a kind of work is done with. */
export interface JobProfile {
  readonly profile: string;
  readonly label: string;
}

/** The kinds of work that have a profile chosen. One that has none is off. */
export type Jobs = { readonly [job in Job]?: JobProfile };

/** How a review that was sent went, recipient by recipient. */
export interface SendAnswer {
  /** How many notes went. */
  readonly notes: number;
  /** How many rejected changes were reverted after. */
  readonly reverted: number;
  readonly sent: readonly { readonly label: string; readonly notes: number }[];
  readonly unsent: readonly {
    readonly label: string;
    readonly notes: number;
    readonly why: string;
  }[];
  /** How many notes went to the default recipient because their own was gone. */
  readonly moved: number;
}

/** How the user likes diffs shown. Kept by the plugin, the same in every view. */
export interface Display {
  readonly layout: "stacked" | "split";
  readonly markers: "bars" | "classic" | "none";
  readonly inline: "word" | "char" | "none";
  readonly backgrounds: boolean;
  readonly wrap: boolean;
}

export const DISPLAY_DEFAULT: Display = {
  layout: "stacked",
  markers: "bars",
  inline: "word",
  backgrounds: true,
  wrap: false,
};

/** What the review view shows now. */
export type Shown =
  | { readonly kind: "file"; readonly path: string; readonly staged: boolean }
  | { readonly kind: "commit"; readonly hash: string; readonly path?: string }
  | { readonly kind: "none" };

/** Everything the views show of the repository, in one piece. */
export interface Snapshot {
  /** Goes up with every change, so a view can tell an old one from a new one. */
  readonly revision: number;
  /** Goes up when the files' contents may have changed, so diffs are asked for again. */
  readonly tree: number;
  readonly repository: RepositoryInfo | null;
  /**
   * Why there is no repository, or what went wrong reading it. One of another machine
   * names the machine, so that the view can offer to allow it or to sign in there.
   */
  readonly problem: {
    readonly code: string;
    readonly message: string;
    readonly machine?: string;
    readonly label?: string;
  } | null;
  /** The folders that are known to be repositories, by their top folders and machines. */
  readonly repositories: readonly Known[];
  /** The other machines where repositories could not be looked for, and why. */
  readonly blocked: readonly Blocked[];
  readonly files: readonly FileEntry[];
  readonly stashes: readonly Stash[];
  /** The marks, by `markKey` of the file, then by the hunk's key. */
  readonly marks: Readonly<Record<string, Readonly<Record<string, Mark>>>>;
  /** How many hunks each file's entry has, by `markKey`, for those that were read. */
  readonly hunks: Readonly<Record<string, number>>;
  readonly notes: readonly Note[];
  /** The agent sessions a note can be sent to; none when no agents plugin can be used. */
  readonly sessions: readonly Target[];
  /** What a new session for a note can be started with. */
  readonly starts: readonly Start[];
  /** The profiles the kinds of work use, where the agents plugin has them chosen. */
  readonly jobs: Jobs;
  /** Whether a plugin that reaches agents is installed and can be used at all. */
  readonly canSend: boolean;
  readonly display: Display;
  readonly shown: Shown;
  /** The agent sessions and subagents that changed files that are changed now. */
  readonly sources: readonly Source[];
  /** The source the files are filtered to, by its key; null for every file. */
  readonly filter: string | null;
  /** The reviewers asked about this repository's files. */
  readonly reviewers: readonly Reviewer[];
}

/** An agent session, or a subagent, that changed files of the repository. */
export interface Source {
  /** The session's key, or for a subagent its session's and its own (`session#sub`). */
  readonly key: string;
  /** The session it is, or that started it. */
  readonly session: string;
  /** For a subagent, its own key. */
  readonly sub?: string;
  readonly title: string;
  /** The agent, by the name the agents plugin knows it by, and what to call it. */
  readonly agent?: string;
  readonly label: string;
  /** How it stands: `wait`, `work`, `done` or `idle`. */
  readonly state: string;
  /** The changed files it changed, as paths of the repository. */
  readonly files: readonly string[];
}

/** How the review of each source stands, for other plugins. */
export interface ReviewState {
  /** Whether the review is open: its pane or its panel is shown somewhere. */
  readonly open: boolean;
  readonly filter: string | null;
  readonly sessions: readonly {
    readonly key: string;
    readonly machine?: string;
    readonly root: string;
    /** How many changed files it changed, and how many of them are still to review. */
    readonly files: number;
    readonly open: number;
  }[];
}

/** The name the marks of a file's entry are kept under. */
export function markKey(path: string, staged: boolean): string {
  return `${staged ? "s" : "w"}:${path}`;
}

/** One hunk of a file's patch. */
export interface HunkInfo {
  /** Tells the hunk from the file's others for as long as its lines are the same. */
  readonly key: string;
  /** The `@@ -a,b +c,d @@` line, with what follows it. */
  readonly header: string;
  readonly oldStart: number;
  readonly oldLines: number;
  readonly newStart: number;
  readonly newLines: number;
  readonly added: number;
  readonly removed: number;
}

/** One file's changes. */
export interface FileDiff {
  readonly path: string;
  readonly from?: string;
  readonly staged: boolean;
  /** The whole patch, as git wrote it; empty for a binary file. */
  readonly patch: string;
  readonly hunks: readonly HunkInfo[];
  readonly binary: boolean;
  /** The patch is longer than is shown, and was cut. */
  readonly truncated: boolean;
}

/** Both sides of a file. A side that is not there (a new file's old one) is null. */
export interface FileSides {
  readonly old: string | null;
  readonly new: string | null;
}

export interface Commit {
  readonly hash: string;
  readonly short: string;
  readonly parents: readonly string[];
  readonly subject: string;
  readonly author: string;
  /** Seconds since 1970. */
  readonly time: number;
  /** The names at it, as git writes them: `HEAD -> refs/heads/main`, `tag: refs/tags/v1`. */
  readonly refs: readonly string[];
}

/** What parts the fields of a commit in git's log, and what ends the commit. */
export const LOG_FIELD = String.fromCharCode(0x1f);
export const LOG_RECORD = String.fromCharCode(0x1e);

/**
 * The format `git log` is given for the history: the commit, its parents, who wrote
 * it and when, the names at it, and its subject last, since only that is free text.
 */
export const LOG_FORMAT = `${["%H", "%P", "%an", "%at", "%D", "%s"].join("%x1f")}%x1e`;

/**
 * A stretch of the history. The view opens the grant and reads git's own output from
 * it (`LOG_FORMAT`), so the commits never pass through the plugin's code.
 */
export interface HistoryStream {
  readonly grant: string;
}

export interface Branch {
  readonly name: string;
  readonly current: boolean;
  readonly remote: boolean;
}

/** The arguments of the calls that take any. */
export interface Args {
  readonly diff:
    | { readonly path: string; readonly staged: boolean; readonly from?: string }
    | { readonly commit: string; readonly path: string };
  readonly contents: { readonly path: string; readonly staged: boolean; readonly from?: string };
  readonly paths: { readonly paths: readonly string[] | "all" };
  readonly hunk: {
    readonly path: string;
    readonly staged: boolean;
    readonly keys: readonly string[];
  };
  readonly mark: {
    /** The file's entry; left out with `keys: "all"`, which is every hunk of every file. */
    readonly path?: string;
    readonly staged?: boolean;
    readonly keys: readonly string[] | "all";
    readonly mark: Mark | null;
  };
  readonly note:
    | { readonly op: "add"; readonly note: NewNote }
    | { readonly op: "edit"; readonly id: string; readonly text: string; readonly kind: NoteKind }
    | { readonly op: "resolve"; readonly id: string; readonly resolved: boolean }
    /** Whom a pending note is for; null is whoever a review goes to by default. */
    | { readonly op: "to"; readonly id: string; readonly to: Recipient | null }
    | { readonly op: "delete"; readonly id: string };
  /** With `to`, every note goes there, whomever it was for. */
  readonly send: { readonly to?: Recipient };
  readonly askToFix: { readonly id: string; readonly to?: Recipient };
  readonly commit: {
    readonly message: string;
    readonly amend?: boolean;
    readonly push?: boolean;
  };
  readonly push: { readonly force?: boolean };
  readonly stash: { readonly message?: string; readonly staged?: boolean };
  readonly stashAct: { readonly index: number; readonly act: "pop" | "apply" | "drop" };
  readonly history: { readonly skip?: number; readonly limit?: number };
  readonly cancelDraft: { readonly ticket: string };
  readonly copy: { readonly text: string };
  readonly openPull: { readonly title: string; readonly body: string };
  readonly useRepository: Place;
  readonly machine: { readonly machine: string };
  readonly filter: { readonly key: string | null };
  readonly startReview: {
    /** The agent, and the profile it is run with, as a `Start` gives them. */
    readonly start: { readonly agent: string; readonly profile?: string };
    /** The file on show, the session the files are filtered to, or every changed file. */
    readonly what: "file" | "session" | "all";
    /** For `file`: which. */
    readonly path?: string;
    readonly focus?: string;
    /** Whether the user's pending notes on those files go with it. */
    readonly notes: boolean;
  };
}
