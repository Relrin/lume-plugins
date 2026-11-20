/**
 * Running git. Every command goes through `git()`, which runs it in the repository's
 * folder with a fixed environment: no prompts, no pager, no colours, messages in one
 * language, and paths written as they are. A command that fails is the plugin's own
 * kind of failure, with what git said.
 */

import {
  type Branch,
  type Commit,
  FAILURES,
  type FileEntry,
  type GitFailure,
  type HistoryPage,
  type RepositoryInfo,
  type Stash,
} from "../shared.ts";
import {
  baseName,
  LOG_FORMAT,
  parseLog,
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

/** How many untracked files have their lines counted, each by a command of its own. */
const UNTRACKED_COUNTED = 40;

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
}

function fail(code: string, message: string, data?: GitFailure): never {
  throw new lume.LumeError(code, message, data);
}

/** The first line git wrote of what went wrong, without its `fatal:` or `error:`. */
function reason(stderr: string, fallback: string): string {
  const line = stderr
    .split("\n")
    .map((one) => one.trim())
    .find((one) => one !== "");
  return (line ?? fallback).replace(/^(fatal|error): /, "");
}

/** Runs git in `folder` and gives what it wrote. */
export async function git(
  folder: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<Ran> {
  const command = `git ${args.join(" ")}`;
  let ran;
  try {
    ran = await lume.process.run("git", [...FIXED, ...args], {
      cwd: folder,
      env: ENV,
      maxOutput: OUTPUT_MAX,
      timeoutMs: options.remote ? REMOTE_MS : LOCAL_MS,
      ...(options.stdin === undefined ? {} : { stdin: options.stdin }),
    });
  } catch (error) {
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

/** The top folder of the repository `folder` is in, if it is in one. */
export async function rootOf(folder: string): Promise<string | null> {
  try {
    const ran = await git(folder, ["rev-parse", "--show-toplevel"], { accept: [128] });
    const root = ran.stdout.trim();
    return ran.code === 0 && root !== "" ? tidyPath(root) : null;
  } catch (error) {
    if (error instanceof lume.LumeError && error.code === FAILURES.noGit) return null;
    throw error;
  }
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
async function operation(root: string): Promise<string | null> {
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

/** Reads the tree: the branch, and every changed file with its counts. */
export async function readTree(root: string): Promise<Tree> {
  const [status, unstaged, staged] = await Promise.all([
    git(root, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all"]),
    git(root, ["diff", "--numstat", "-z", "-M"]),
    git(root, ["diff", "--cached", "--numstat", "-z", "-M"]),
  ]);
  const read = parseStatus(status.stdout);
  const counts = { false: parseNumstat(unstaged.stdout), true: parseNumstat(staged.stdout) };
  const untracked = read.files.filter((file) => file.untracked).slice(0, UNTRACKED_COUNTED);
  const counted = await Promise.all(
    untracked.map((file) =>
      git(root, ["diff", "--no-index", "--numstat", "-z", "--", ZERO_DEVICE, file.path], {
        accept: [1],
      }).then(
        (ran) => [...parseNumstat(ran.stdout).values()][0],
        () => undefined,
      ),
    ),
  );
  const ofUntracked = new Map(untracked.map((file, at) => [file.path, counted[at]]));
  const files = read.files.map((file): FileEntry => {
    const found = file.untracked
      ? ofUntracked.get(file.path)
      : counts[String(file.staged) as "true" | "false"].get(file.path);
    return found ? { ...file, ...found } : file;
  });
  const conflicted = files.some((file) => file.conflicted);
  const repository: RepositoryInfo = {
    root,
    name: baseName(root),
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
      unstaged.stdout,
      staged.stdout,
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

/** One file's patch, as git writes it. */
export function diffOf(
  root: string,
  file: Pick<FileEntry, "path" | "from" | "staged" | "untracked">,
  whole = false,
): Promise<Ran> {
  return git(root, diffArgs(file, whole ? "-U1000000" : "-U3"), { accept: [1] });
}

/** What a commit did to one file, as a patch. */
export function commitDiffOf(
  root: string,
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
export async function commitFiles(root: string, hash: string): Promise<FileEntry[]> {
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

export async function stashes(root: string): Promise<Stash[]> {
  const ran = await git(root, ["stash", "list", `--format=${STASH_FORMAT}`]);
  return parseStashes(ran.stdout);
}

export async function history(root: string, skip: number, limit: number): Promise<HistoryPage> {
  const ran = await git(
    root,
    [
      "log",
      "--topo-order",
      "--decorate=full",
      `--format=${LOG_FORMAT}`,
      `--skip=${skip}`,
      `-n${limit + 1}`,
      "HEAD",
      "--branches",
      "--remotes",
      "--tags",
    ],
    // A repository with no commit yet has no history, which is no failure.
    { accept: [128] },
  );
  const commits: Commit[] = ran.code === 0 ? parseLog(ran.stdout) : [];
  return { commits: commits.slice(0, limit), more: commits.length > limit };
}

export async function branches(root: string): Promise<Branch[]> {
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
