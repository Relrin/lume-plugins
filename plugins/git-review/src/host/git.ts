/**
 * Running git. Every command goes through `git()`, which runs it in the repository's
 * folder with a fixed environment: no prompts, no pager, no colours, messages in one
 * language, and paths written as they are. A command that fails is the plugin's own
 * kind of failure, with what git said.
 *
 * A repository is a `Place`: its top folder, and the machine it is on where that is
 * another. There git is the one installed on that machine, run by Lume where the
 * session is, and the folder is a path of that machine's.
 */

import {
  type Branch,
  FAILURES,
  type FileEntry,
  type GitFailure,
  type Known,
  LOG_FORMAT,
  type MachineFailure,
  type Place,
  type RepositoryInfo,
  type Stash,
} from "../shared.ts";
import {
  baseName,
  type Counts,
  parseLineCounts,
  parseNumstat,
  parseStashes,
  parseStatus,
  STASH_FORMAT,
  tidyPath,
} from "./patch.ts";

/** How long a command that stays on this machine may take, and one that goes to a server. */
const LOCAL_MS = 30_000;
const REMOTE_MS = 120_000;

/** The most of a command's output that is kept. */
const OUTPUT_MAX = 8 * 1024 * 1024;

/**
 * How many untracked files have their lines counted, and how long their paths may be
 * together: one command is given them all.
 */
const UNTRACKED_COUNTED = 400;
const UNTRACKED_PATHS_MAX = 16_000;

/**
 * The most that is kept of the patch of every changed file together. The plugin's code
 * takes it in one piece, so it is kept to what is quickly taken; the files past it are
 * read one by one.
 */
const TOGETHER_MAX = 2 * 1024 * 1024;

/** How many of them are counted by a command of their own, where the one gave nothing. */
const COUNTED_ALONE = 40;

const ENV = {
  GIT_TERMINAL_PROMPT: "0",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_PAGER: "cat",
  LC_ALL: "C",
};

const FIXED = ["-c", "core.quotepath=false", "-c", "color.ui=false", "-c", "core.fsmonitor=false"];

export interface Ran {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
  readonly truncated: boolean;
}

export interface RunOptions {
  /** Exit codes that are answers and not failures, besides 0. */
  readonly accept?: readonly number[];
  readonly stdin?: string;
  readonly remote?: boolean;
  /** The kind of failure a bad exit is; `git.failed` if left out. */
  readonly failure?: string;
  /** The most of its output that is kept, where that is less than is kept otherwise. */
  readonly maxOutput?: number;
}

function fail(code: string, message: string, data?: GitFailure | MachineFailure): never {
  throw new lume.LumeError(code, message, data);
}

/** The machine `at` is on, as the call to run a program there names it. */
function machineOf(at: Place): { machine?: string } {
  return at.machine === undefined ? {} : { machine: at.machine };
}

/**
 * What Lume says of a machine where a program could not be run there, as one of the
 * plugin's kinds of failure with the machine named. Anything else is left as it was.
 */
export function machineFailure(at: Known, error: unknown): never {
  const code = error instanceof lume.LumeError ? String(error.code) : "failed";
  const told = (error instanceof lume.LumeError ? error.data : null) as Partial<MachineFailure> | null;
  const machine = at.machine ?? "";
  const label =
    typeof told?.label === "string" && told.label !== "" ? told.label : (at.label ?? machine);
  const data: MachineFailure = { machine, label };
  switch (code) {
    case "machine_not_allowed":
      fail(FAILURES.notAllowed, `Git review is not allowed to run git on ${label}.`, data);
    case "sign_in":
      fail(FAILURES.signIn, `${label} wants you to sign in before git can run there.`, data);
    case "not_connected":
    case "unavailable":
      fail(FAILURES.notConnected, `${label} is not connected.`, data);
    case "program_missing":
      fail(FAILURES.noGit, `There is no git on ${label}.`, data);
    case "cannot_run":
      fail(FAILURES.noGit, `${label} cannot run programs for Lume, so git cannot be run there.`, data);
    case "folder_missing":
      fail(FAILURES.folderGone, `${at.root} is not there on ${label} any more.`, data);
    default:
      throw error;
  }
}

/** The first line git wrote of what went wrong, without its `fatal:` or `error:`. */
function reason(stderr: string, fallback: string): string {
  const line = stderr
    .split("\n")
    .map((one) => one.trim())
    .find((one) => one !== "");
  return (line ?? fallback).replace(/^(fatal|error): /, "");
}

/** Runs git in the folder of `at`, on its machine, and gives what it wrote. */
export async function git(
  at: Place,
  args: readonly string[],
  options: RunOptions = {},
): Promise<Ran> {
  const command = `git ${args.join(" ")}`;
  let ran;
  try {
    ran = await lume.process.run("git", [...FIXED, ...args], {
      cwd: at.root,
      ...machineOf(at),
      env: ENV,
      maxOutput: Math.min(options.maxOutput ?? OUTPUT_MAX, OUTPUT_MAX),
      // Another machine is further away: a command there is given the longer time.
      timeoutMs: options.remote || at.machine !== undefined ? REMOTE_MS : LOCAL_MS,
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
    });
  } catch (error) {
    if (at.machine !== undefined) machineFailure(at, error);
    const code = error instanceof lume.LumeError ? String(error.code) : "failed";
    // The folder went, or git is not there to run.
    if (code === "not_found" || code === "unavailable") {
      fail(FAILURES.noGit, error instanceof Error ? error.message : "git could not be run");
    }
    throw error;
  }
  const code = ran.code ?? null;
  if (ran.timedOut) {
    fail(FAILURES.failed, `${args[0] ?? "git"} took too long and was stopped`, {
      command,
      stderr: ran.stderr,
      code,
    });
  }
  if (code !== 0 && !(code !== null && options.accept?.includes(code))) {
    fail(options.failure ?? FAILURES.failed, reason(ran.stderr, `${command} failed`), {
      command,
      stderr: ran.stderr.slice(0, 4000),
      code,
    });
  }
  return { stdout: ran.stdout, stderr: ran.stderr, code, truncated: ran.truncated };
}

/**
 * The top folder of the repository a folder is in, on the machine of `at`; null when
 * git ran and said it is in none. Where git could not be asked, that is thrown, and
 * says nothing of whether the folder is in a repository.
 */
export async function rootOf(at: Place): Promise<string | null> {
  const ran = await git(at, ["rev-parse", "--show-toplevel"], { accept: [128] });
  const root = ran.stdout.trim();
  return ran.code === 0 && root !== "" ? tidyPath(root) : null;
}

/** What was read of the tree. */
export interface Tree {
  readonly repository: RepositoryInfo;
  readonly files: FileEntry[];
  /** Changes whenever what was read does. */
  readonly print: string;
}

const ZERO_DEVICE = "/dev/null";

/** A merge, rebase, cherry-pick or revert that is under way. */
async function operation(root: Place): Promise<string | null> {
  const heads: readonly (readonly [string, string])[] = [
    ["MERGE_HEAD", "Merging"],
    ["REBASE_HEAD", "Rebasing"],
    ["CHERRY_PICK_HEAD", "Cherry-picking"],
    ["REVERT_HEAD", "Reverting"],
  ];
  const found = await Promise.all(
    heads.map(([ref]) => git(root, ["rev-parse", "-q", "--verify", ref], { accept: [1, 128] })),
  );
  const at = found.findIndex((ran) => ran.code === 0);
  return at === -1 ? null : (heads[at]?.[1] ?? null);
}

/**
 * How many lines each of some untracked files has. One command counts the lines of
 * them all; a file it says nothing of has no lines or is not text, and which of the
 * two is asked of a command of its own.
 */
async function countUntracked(
  root: Place,
  paths: readonly string[],
): Promise<(Counts | undefined)[]> {
  if (paths.length === 0) return [];
  const lines = await git(
    root,
    ["grep", "--untracked", "--no-color", "-c", "-I", "-z", "-e", "", "--", ...paths],
    // No file with a line in it is no failure.
    { accept: [1] },
  ).then(
    (ran) => parseLineCounts(ran.stdout),
    () => new Map<string, number>(),
  );
  let alone = 0;
  return Promise.all(
    paths.map((path) => {
      const found = lines.get(path);
      if (found !== undefined) return { added: found, removed: 0, binary: false };
      if (alone >= COUNTED_ALONE) return undefined;
      alone += 1;
      return git(root, ["diff", "--no-index", "--numstat", "-z", "--", ZERO_DEVICE, path], {
        accept: [1],
      }).then(
        (ran) => [...parseNumstat(ran.stdout).values()][0],
        () => undefined,
      );
    }),
  );
}

/**
 * Reads the tree: the branch, and every changed file with its counts. `before` is the
 * tree as it was last read: the lines of what is staged, or of what is not, are
 * counted beside the status only where there was something of that kind, and after it
 * where the status says there now is.
 */
export async function readTree(root: Known, before: Tree | null = null): Promise<Tree> {
  const numstat = (staged: boolean) =>
    git(root, ["diff", ...(staged ? ["--cached"] : []), "--numstat", "-z", "-M"]);
  const had = (staged: boolean) =>
    before === null || before.files.some((file) => !file.untracked && file.staged === staged);
  const early = {
    false: had(false) ? numstat(false) : null,
    true: had(true) ? numstat(true) : null,
  };
  // A count that fails is thrown where it is awaited below, not here.
  early.false?.catch(() => undefined);
  early.true?.catch(() => undefined);
  const status = await git(root, [
    "status",
    "--porcelain=v2",
    "--branch",
    "-z",
    "--untracked-files=all",
  ]);
  const read = parseStatus(status.stdout);
  const has = (staged: boolean) =>
    read.files.some((file) => !file.untracked && file.staged === staged);
  const untracked: FileEntry[] = [];
  let length = 0;
  for (const file of read.files) {
    if (!file.untracked) continue;
    length += file.path.length + 1;
    if (untracked.length >= UNTRACKED_COUNTED || length > UNTRACKED_PATHS_MAX) break;
    untracked.push(file);
  }
  const [unstaged, staged, counted] = await Promise.all([
    early.false ?? (has(false) ? numstat(false) : null),
    early.true ?? (has(true) ? numstat(true) : null),
    countUntracked(
      root,
      untracked.map((file) => file.path),
    ),
  ]);
  const counts = {
    false: parseNumstat(unstaged?.stdout ?? ""),
    true: parseNumstat(staged?.stdout ?? ""),
  };
  const ofUntracked = new Map(untracked.map((file, at) => [file.path, counted[at]]));
  const files = read.files.map((file): FileEntry => {
    const found = file.untracked
      ? ofUntracked.get(file.path)
      : counts[String(file.staged) as "true" | "false"].get(file.path);
    return found ? { ...file, ...found } : file;
  });
  const conflicted = files.some((file) => file.conflicted);
  const repository: RepositoryInfo = {
    root: root.root,
    ...(root.machine === undefined
      ? {}
      : { machine: root.machine, machineLabel: root.label ?? root.machine }),
    name: baseName(root.root),
    branch: read.branch,
    head: read.oid === null ? null : read.oid.slice(0, 8),
    upstream: read.upstream,
    ahead: read.ahead,
    behind: read.behind,
    // Looked for only where it shows: it costs four commands.
    operation: conflicted || read.branch === null ? await operation(root) : null,
  };
  return {
    repository,
    files,
    print: [
      status.stdout,
      unstaged?.stdout ?? "",
      staged?.stdout ?? "",
      counted.map((one) => one?.added).join(),
    ].join("\x01"),
  };
}

/** The arguments that make one file's patch. */
function diffArgs(
  file: Pick<FileEntry, "path" | "from" | "staged" | "untracked">,
  context: string,
): string[] {
  const shape = ["--no-color", "--no-ext-diff", "--patch", context, "-M"];
  if (file.untracked) return ["diff", "--no-index", ...shape, "--", ZERO_DEVICE, file.path];
  const paths = file.from === undefined ? [file.path] : [file.from, file.path];
  return ["diff", ...(file.staged ? ["--cached"] : []), ...shape, "--", ...paths];
}

/**
 * The patch of every file git knows that changed, staged or not, in one piece: the
 * same as each file's own patch, one after another.
 */
export function diffOfAll(root: Place, staged: boolean): Promise<Ran> {
  return git(
    root,
    [
      "diff",
      ...(staged ? ["--cached"] : []),
      "--no-color",
      "--no-ext-diff",
      "--patch",
      "-U3",
      "-M",
    ],
    { maxOutput: TOGETHER_MAX },
  );
}

/** One file's patch, as git writes it. */
export function diffOf(
  root: Place,
  file: Pick<FileEntry, "path" | "from" | "staged" | "untracked">,
  whole = false,
): Promise<Ran> {
  return git(root, diffArgs(file, whole ? "-U1000000" : "-U3"), { accept: [1] });
}

/** The most of a patch that is read for an agent: a little more than it is given. */
const FOR_AGENT_MAX = 256 * 1024;

/** The tree with nothing in it, which a repository's first commit is compared with. */
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

/** Some changes as an agent is shown them: the list of files whole, the patch perhaps cut. */
export interface Shown {
  readonly stat: string;
  readonly patch: string;
  readonly cut: boolean;
}

/**
 * The changes `git diff` shows for `what`: `["--cached"]` for what is staged, or
 * commits. Anything in it the user typed must have been looked at first; it is given
 * to git after the mark that ends its options.
 */
export async function changesOf(root: Place, what: readonly string[]): Promise<Shown> {
  const [stat, patch] = await Promise.all([
    git(root, ["diff", "--no-color", "--no-ext-diff", "--stat=120", "-M", ...what]),
    git(root, ["diff", "--no-color", "--no-ext-diff", "--patch", "-U3", "-M", ...what], {
      maxOutput: FOR_AGENT_MAX,
    }),
  ]);
  return { stat: stat.stdout, patch: patch.stdout, cut: patch.truncated };
}

/** Commits as `git diff` is given them, after the mark that ends its options. */
export function commits(...revisions: string[]): string[] {
  return ["--end-of-options", ...revisions, "--"];
}

/** Whether `revision` names a commit. */
export async function isCommit(root: Place, revision: string): Promise<boolean> {
  const ran = await git(
    root,
    ["rev-parse", "-q", "--verify", "--end-of-options", `${revision}^{commit}`],
    { accept: [1, 128] },
  );
  return ran.code === 0;
}

/** What one commit changed, compared with its first parent, or with nothing if it has none. */
export async function commitChanges(root: Place, revision: string): Promise<Shown> {
  const parent = (await isCommit(root, `${revision}^`)) ? `${revision}^` : EMPTY_TREE;
  return changesOf(root, commits(parent, revision));
}

/** The subjects of the last commits, newest first; none in a repository without any. */
export async function lastSubjects(root: Place, count: number): Promise<string[]> {
  const ran = await git(root, ["log", `-n${count}`, "--format=%s"], { accept: [128] });
  return ran.code === 0 ? ran.stdout.split("\n").filter((line) => line.trim() !== "") : [];
}

/** The commits `git log` lists for `what`, each with its subject and what it says below. */
export async function commitsText(root: Place, what: readonly string[]): Promise<string> {
  const ran = await git(root, ["log", "--no-merges", "-n100", "--format=- %h %s%n%w(0,4,4)%b", ...what], {
    maxOutput: FOR_AGENT_MAX,
    accept: [128],
  });
  return ran.code === 0
    ? ran.stdout
        .split("\n")
        .filter((line) => line.trim() !== "")
        .join("\n")
    : "";
}

/** The branch this one follows on the server, as `origin/main`, where it follows one. */
export async function upstreamOf(root: Place): Promise<string | null> {
  const ran = await git(root, ["rev-parse", "-q", "--verify", "--abbrev-ref", "@{upstream}"], {
    accept: [1, 128],
  });
  const name = ran.stdout.trim();
  return ran.code === 0 && name !== "" ? name : null;
}

/** The files git does not know yet, so many of them at most. */
export async function untrackedPaths(root: Place, most: number): Promise<string[]> {
  const ran = await git(root, ["ls-files", "--others", "--exclude-standard", "-z"], {
    maxOutput: 256 * 1024,
  });
  return ran.stdout
    .split("\0")
    .filter((path) => path !== "")
    .slice(0, most);
}

/** The branch pull requests are merged into: its name there, and how it is named here. */
export interface Base {
  readonly name: string;
  readonly ref: string;
}

/**
 * The branch a pull request would merge into: the one the server calls its main
 * branch, or else `main`, or else `master`, on the server before here.
 */
export async function baseOf(root: Place): Promise<Base | null> {
  const head = await git(root, ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"], {
    accept: [1, 128],
  });
  const main = head.stdout.trim();
  if (head.code === 0 && main.startsWith("origin/")) {
    return { name: main.slice("origin/".length), ref: main };
  }
  for (const ref of ["origin/main", "origin/master", "main", "master"]) {
    if (await isCommit(root, ref)) return { name: ref.replace(/^origin\//, ""), ref };
  }
  return null;
}

/** The address of the remote called `origin`, where there is one. */
export async function remoteAddress(root: Place): Promise<string | null> {
  const ran = await git(root, ["remote", "get-url", "origin"], { accept: [1, 2, 128] });
  const address = ran.stdout.trim();
  return ran.code === 0 && address !== "" ? address : null;
}

/** What a commit did to one file, as a patch. */
export function commitDiffOf(
  root: Place,
  hash: string,
  path: string,
  whole = false,
): Promise<Ran> {
  return git(root, [
    "show",
    "--format=",
    "--no-color",
    "--no-ext-diff",
    "--patch",
    whole ? "-U1000000" : "-U3",
    "-M",
    hash,
    "--",
    path,
  ]);
}

/** The files a commit changed, with their counts. */
export async function commitFiles(root: Place, hash: string): Promise<FileEntry[]> {
  const [names, numbers] = await Promise.all([
    git(root, ["show", "--format=", "--name-status", "-z", "-M", hash]),
    git(root, ["show", "--format=", "--numstat", "-z", "-M", hash]),
  ]);
  const counts = parseNumstat(numbers.stdout);
  const parts = names.stdout.split("\0").filter((part) => part !== "");
  const files: FileEntry[] = [];
  for (let at = 0; at < parts.length; at++) {
    const code = parts[at] ?? "";
    const renamed = code.startsWith("R") || code.startsWith("C");
    const from = renamed ? parts[at + 1] : undefined;
    const path = parts[at + (renamed ? 2 : 1)] ?? "";
    at += renamed ? 2 : 1;
    const found = counts.get(path);
    files.push({
      path,
      ...(from === undefined ? {} : { from }),
      status: ("MADRCT".includes(code[0] ?? "") ? code[0] : "M") as FileEntry["status"],
      staged: false,
      untracked: false,
      conflicted: false,
      added: found?.added ?? 0,
      removed: found?.removed ?? 0,
      binary: found?.binary ?? false,
    });
  }
  return files;
}

export async function stashes(root: Place): Promise<Stash[]> {
  const ran = await git(root, ["stash", "list", `--format=${STASH_FORMAT}`]);
  return parseStashes(ran.stdout);
}

/**
 * Starts git writing a stretch of the history, newest first and no commit before its
 * children, from every branch and tag. What it writes is read from the program's
 * output as it comes.
 */
export async function historyLog(root: Place, skip: number, limit: number) {
  try {
    return await startLog(root, skip, limit);
  } catch (error) {
    if (root.machine !== undefined) machineFailure(root, error);
    throw error;
  }
}

function startLog(root: Place, skip: number, limit: number) {
  return lume.process.spawn(
    "git",
    [
      ...FIXED,
      "log",
      "--date-order",
      "--decorate=full",
      `--format=${LOG_FORMAT}`,
      `--skip=${skip}`,
      `-n${limit}`,
      "HEAD",
      "--branches",
      "--remotes",
      "--tags",
    ],
    { cwd: root.root, ...machineOf(root), env: ENV },
  );
}

export async function branches(root: Place): Promise<Branch[]> {
  const ran = await git(root, [
    "for-each-ref",
    "--format=%(HEAD)%09%(refname)",
    "--sort=-committerdate",
    "refs/heads",
    "refs/remotes",
  ]);
  const found: Branch[] = [];
  for (const line of ran.stdout.split("\n")) {
    const [head = "", ref = ""] = line.split("\t");
    if (ref === "" || ref.endsWith("/HEAD")) continue;
    const remote = ref.startsWith("refs/remotes/");
    found.push({
      name: ref.replace(/^refs\/(heads|remotes)\//, ""),
      current: head === "*",
      remote,
    });
  }
  return found;
}
