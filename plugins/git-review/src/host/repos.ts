/**
 * The state of any number of repositories, for other plugins: the branch, how many
 * files changed, the commits to push and to pull, the worktrees, and the pull request
 * of a branch where `gh` can say. It is read apart from the repository the review
 * follows, with the least git can be asked: counts only, no patches.
 *
 * What was read is kept a little while, so that a plugin that asks every few seconds
 * runs git no more often than that; a machine where git cannot run is not asked again
 * for a while.
 */

import type { Known, Place } from "../shared.ts";
import { parseStatus, parseWorktrees, tidyPath, type Worktree } from "./patch.ts";
import { placeKey } from "./places.ts";

/** How long what was read of a repository's state is given again without asking git. */
export const STATUS_MS = 1500;
/** How long its worktrees are, where the branch and its commit stayed as they were. */
export const WORKTREES_MS = 30_000;
/** How long a machine where git could not run is left alone. */
export const BLOCKED_MS = 30_000;
/** How long a folder found in no repository is taken to be in none. */
export const OUTSIDE_MS = 30_000;
/** How long a branch's pull request is given again without asking `gh`. */
export const PULL_MS = 60_000;
/** How long a machine whose `gh` is missing or signed out is not asked again. */
export const NO_GH_MS = 10 * 60_000;
/** How many commands run at once. */
export const AT_ONCE = 4;

/** What a repository is now, or why it could not be read. */
export interface RepoStatus {
  /** The folder it was asked for, as it was given. */
  readonly place: Place;
  /** The repository's top folder, with forward slashes. */
  readonly root: string;
  readonly branch: string | null;
  readonly head: string | null;
  readonly upstream: string | null;
  readonly ahead: number;
  readonly behind: number;
  /** How many paths have changes, staged or not, untracked ones among them. */
  readonly dirty: number;
  readonly worktrees: readonly Worktree[];
  /** Where git could not be run on the place's machine: why, and the machine. */
  readonly blocked?: { readonly code: string; readonly machine: string; readonly label: string };
}

/** A branch's open pull request. */
export interface PullRequest {
  readonly place: Place;
  readonly branch: string;
  readonly number: number;
  readonly url: string;
  readonly state: string;
}

/** What a command wrote. */
export interface Output {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
}

/** How the commands are run, given by the plugin's code and by tests. */
export interface Runner {
  /** Runs git in the place's folder; a failure is thrown as `git()` throws it. */
  git(at: Known, args: readonly string[], accept?: readonly number[]): Promise<Output>;
  /** Runs `gh` there; a failure to start it is thrown. */
  gh(at: Known, args: readonly string[]): Promise<Output>;
  now(): number;
}

/** The kinds of failure that say a machine can't be used, as `machineFailure` gives them. */
const MACHINE_CODES = new Set([
  "git.not-allowed",
  "git.sign-in",
  "git.not-connected",
  "git.unavailable",
]);

interface Kept<T> {
  readonly at: number;
  readonly value: T;
}

/** Lets no more than a few things run at once. */
function limiter(most: number): <T>(run: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async <T>(run: () => Promise<T>): Promise<T> => {
    if (running >= most) await new Promise<void>((go) => waiting.push(go));
    running += 1;
    try {
      return await run();
    } finally {
      running -= 1;
      waiting.shift()?.();
    }
  };
}

function codeOf(error: unknown): string {
  const told = error as { code?: unknown } | null;
  return typeof told?.code === "string" ? told.code : "failed";
}

function labelOf(error: unknown, at: Known): string {
  const data = (error as { data?: { label?: unknown } } | null)?.data;
  return typeof data?.label === "string" && data.label !== "" ? data.label : (at.label ?? at.machine ?? "");
}

/** Whether `gh` said it is signed in to nothing. */
export function signedOut(stderr: string): boolean {
  return /gh auth login|not logged in|authentication/i.test(stderr);
}

/** Reads what `gh pr view --json number,url,state` wrote. */
export function parsePull(stdout: string): { number: number; url: string; state: string } | null {
  try {
    const told = JSON.parse(stdout) as Record<string, unknown>;
    const number = told["number"];
    const url = told["url"];
    const state = told["state"];
    if (typeof number !== "number" || typeof url !== "string" || typeof state !== "string") return null;
    return { number, url, state };
  } catch {
    return null;
  }
}

/** Counts the paths a status names, a rename or a file both staged and not once. */
function changedPaths(text: string): number {
  return new Set(parseStatus(text).files.map((file) => file.path)).size;
}

export class Repos {
  private readonly run: Runner;
  private readonly limit = limiter(AT_ONCE);
  /** The top folder each folder is in, or null for none, by `placeKey`. */
  private readonly roots = new Map<string, Kept<string | null>>();
  private readonly states = new Map<string, Kept<Omit<RepoStatus, "place">>>();
  private readonly trees = new Map<string, Kept<{ print: string; list: Worktree[] }>>();
  private readonly blocked = new Map<string, Kept<NonNullable<RepoStatus["blocked"]>>>();
  private readonly pulls = new Map<string, Kept<PullRequest | null>>();
  private readonly noGh = new Map<string, number>();
  /** Readings under way, so that two who ask at once share one. */
  private readonly reading = new Map<string, Promise<Omit<RepoStatus, "place"> | null>>();

  constructor(run: Runner) {
    this.run = run;
  }

  /** Lets go of what was read of one repository, after the plugin itself changed it. */
  forget(at: Place): void {
    const key = placeKey({ ...at, root: tidyPath(at.root) });
    this.states.delete(key);
    for (const pull of this.pulls.keys()) if (pull.startsWith(`${key}\n`)) this.pulls.delete(pull);
  }

  /** Lets go of everything, as after the user allowed a machine. */
  clear(): void {
    this.roots.clear();
    this.states.clear();
    this.trees.clear();
    this.blocked.clear();
  }

  /** The state of each place's repository, in the order asked; null where it is in none. */
  async status(places: readonly Known[]): Promise<(RepoStatus | null)[]> {
    return Promise.all(
      places.map(async (place) => {
        const blocked = place.machine === undefined ? undefined : this.blocked.get(place.machine);
        if (blocked && this.run.now() - blocked.at < BLOCKED_MS) {
          return { ...empty(place), blocked: blocked.value };
        }
        try {
          const read = await this.read(place);
          return read === null ? null : { place: strip(place), ...read };
        } catch (error) {
          const code = codeOf(error);
          if (place.machine !== undefined && MACHINE_CODES.has(code)) {
            const value = { code, machine: place.machine, label: labelOf(error, place) };
            this.blocked.set(place.machine, { at: this.run.now(), value });
            return { ...empty(place), blocked: value };
          }
          // A folder that went, or git that failed: nothing to say of it now.
          return null;
        }
      }),
    );
  }

  async rootOf(place: Known): Promise<string | null> {
    const key = placeKey({ ...place, root: tidyPath(place.root) });
    const kept = this.roots.get(key);
    if (kept && (kept.value !== null || this.run.now() - kept.at < OUTSIDE_MS)) return kept.value;
    const ran = await this.limit(() => this.run.git(place, ["rev-parse", "--show-toplevel"], [128]));
    const found = ran.code === 0 && ran.stdout.trim() !== "" ? tidyPath(ran.stdout.trim()) : null;
    this.roots.set(key, { at: this.run.now(), value: found });
    return found;
  }

  private read(place: Known): Promise<Omit<RepoStatus, "place"> | null> {
    const key = placeKey(place);
    const under = this.reading.get(key);
    if (under) return under;
    const reading = this.readNow(place).finally(() => this.reading.delete(key));
    this.reading.set(key, reading);
    return reading;
  }

  private async readNow(place: Known): Promise<Omit<RepoStatus, "place"> | null> {
    const top = await this.rootOf(place);
    if (top === null) return null;
    const at: Known = { ...place, root: top };
    const key = placeKey(at);
    const kept = this.states.get(key);
    if (kept && this.run.now() - kept.at < STATUS_MS) return kept.value;
    const ran = await this.limit(() =>
      this.run.git(at, ["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=normal"]),
    );
    if (place.machine !== undefined) this.blocked.delete(place.machine);
    const status = parseStatus(ran.stdout);
    const worktrees = await this.worktreesOf(at, `${status.branch}\n${status.oid}`);
    const value = {
      root: top,
      branch: status.branch,
      head: status.oid === null ? null : status.oid.slice(0, 8),
      upstream: status.upstream,
      ahead: status.ahead,
      behind: status.behind,
      dirty: changedPaths(ran.stdout),
      worktrees,
    };
    this.states.set(key, { at: this.run.now(), value });
    return value;
  }

  /** The worktrees, read again where the branch or its commit moved, or after a while. */
  private async worktreesOf(at: Known, print: string): Promise<Worktree[]> {
    const key = placeKey(at);
    const kept = this.trees.get(key);
    if (kept && kept.value.print === print && this.run.now() - kept.at < WORKTREES_MS) {
      return kept.value.list;
    }
    const list = await this.limit(() => this.run.git(at, ["worktree", "list", "--porcelain", "-z"])).then(
      (ran) => parseWorktrees(ran.stdout),
      // A git too old for `-z`, or anything else: no worktrees are said.
      () => [] as Worktree[],
    );
    this.trees.set(key, { at: this.run.now(), value: { print, list } });
    return list;
  }

  /** The open pull request of each branch, in the order asked; null where there is none to say. */
  async pull(asks: readonly (Known & { branch: string })[]): Promise<(PullRequest | null)[]> {
    return Promise.all(
      asks.map(async (ask) => {
        const machine = ask.machine ?? "";
        const off = this.noGh.get(machine);
        if (off !== undefined && this.run.now() - off < NO_GH_MS) return null;
        const at: Known = { ...ask, root: tidyPath(ask.root) };
        const key = `${placeKey(at)}\n${ask.branch}`;
        const kept = this.pulls.get(key);
        if (kept && this.run.now() - kept.at < PULL_MS) return kept.value;
        let ran: Output;
        try {
          ran = await this.limit(() =>
            this.run.gh(at, ["pr", "view", ask.branch, "--json", "number,url,state"]),
          );
        } catch {
          // No gh there, or nothing can be run there: it is not asked again for a while.
          this.noGh.set(machine, this.run.now());
          return null;
        }
        if (ran.code !== 0 && signedOut(ran.stderr)) {
          this.noGh.set(machine, this.run.now());
          return null;
        }
        const told = ran.code === 0 ? parsePull(ran.stdout) : null;
        const value: PullRequest | null =
          told !== null && told.state === "OPEN"
            ? { place: strip(ask), branch: ask.branch, ...told }
            : null;
        this.pulls.set(key, { at: this.run.now(), value });
        return value;
      }),
    );
  }
}

/** A place as it is given back: its machine and folder, without what else came with it. */
function strip(place: Known): Place {
  return place.machine === undefined ? { root: place.root } : { machine: place.machine, root: place.root };
}

function empty(place: Known): RepoStatus {
  return {
    place: strip(place),
    root: tidyPath(place.root),
    branch: null,
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    dirty: 0,
    worktrees: [],
  };
}
