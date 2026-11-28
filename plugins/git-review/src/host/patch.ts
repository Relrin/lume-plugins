/**
 * Reading what git prints: the status of the tree, the counts of changed lines, and
 * patches cut into their hunks. Nothing here runs anything or needs Lume, so all of it
 * is tested with plain text.
 */

import type { FileEntry, FileSides, HunkInfo, Stash, StatusLetter } from "../shared.ts";

/** What `git status --porcelain=v2 --branch -z` says. */
export interface Status {
  readonly oid: string | null;
  readonly branch: string | null;
  readonly upstream: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly files: FileEntry[];
}

function letter(code: string): StatusLetter {
  return "MADRCUT".includes(code) ? (code as StatusLetter) : "M";
}

/** Reads `git status --porcelain=v2 --branch -z`. */
export function parseStatus(text: string): Status {
  const parts = text.split("\0");
  let oid: string | null = null;
  let branch: string | null = null;
  let upstream: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: FileEntry[] = [];
  const entry = (
    path: string,
    status: StatusLetter,
    staged: boolean,
    more: Partial<FileEntry> = {},
  ): FileEntry => ({
    path,
    status,
    staged,
    untracked: false,
    conflicted: false,
    added: 0,
    removed: 0,
    binary: false,
    ...more,
  });
  for (let at = 0; at < parts.length; at++) {
    const part = parts[at] ?? "";
    if (part === "") continue;
    if (part.startsWith("# ")) {
      const [, key, ...rest] = part.split(" ");
      const value = rest.join(" ");
      if (key === "branch.oid") oid = value === "(initial)" ? null : value;
      else if (key === "branch.head") branch = value === "(detached)" ? null : value;
      else if (key === "branch.upstream") upstream = value;
      else if (key === "branch.ab") {
        const found = /^\+(\d+) -(\d+)$/.exec(value);
        if (found) {
          ahead = Number(found[1]);
          behind = Number(found[2]);
        }
      }
      continue;
    }
    const kind = part[0];
    if (kind === "?") {
      files.push(entry(part.slice(2), "?", false, { untracked: true }));
      continue;
    }
    if (kind === "1" || kind === "2") {
      // 1 XY sub mH mI mW hH hI path        2 XY sub mH mI mW hH hI Xscore path NUL orig
      const fields = part.split(" ");
      const xy = fields[1] ?? "..";
      const skip = kind === "1" ? 8 : 9;
      const path = fields.slice(skip).join(" ");
      let from: string | undefined;
      if (kind === "2") {
        from = parts[at + 1];
        at += 1;
      }
      const index = xy[0] ?? ".";
      const tree = xy[1] ?? ".";
      if (index !== ".") {
        const renamed = index === "R" || index === "C";
        files.push(entry(path, letter(index), true, renamed && from ? { from } : {}));
      }
      if (tree !== ".") {
        const renamed = tree === "R" || tree === "C";
        files.push(entry(path, letter(tree), false, renamed && from ? { from } : {}));
      }
      continue;
    }
    if (kind === "u") {
      // u XY sub m1 m2 m3 mW h1 h2 h3 path
      const path = part.split(" ").slice(10).join(" ");
      files.push(entry(path, "U", false, { conflicted: true }));
    }
  }
  return { oid, branch, upstream, ahead, behind, files };
}

/** The counts of one file in `git diff --numstat -z`. */
export interface Counts {
  readonly added: number;
  readonly removed: number;
  readonly binary: boolean;
}

/** Reads `git diff --numstat -z`: the counts of each file, by its path now. */
export function parseNumstat(text: string): Map<string, Counts> {
  const counts = new Map<string, Counts>();
  const parts = text.split("\0");
  for (let at = 0; at < parts.length; at++) {
    const part = parts[at] ?? "";
    if (part === "") continue;
    const [added = "", removed = "", ...rest] = part.split("\t");
    let path = rest.join("\t");
    // A renamed file is written as the counts alone, then the old path, then the new.
    if (path === "") {
      path = parts[at + 2] ?? "";
      at += 2;
    }
    const binary = added === "-";
    counts.set(path, {
      added: binary ? 0 : Number(added) || 0,
      removed: binary ? 0 : Number(removed) || 0,
      binary,
    });
  }
  return counts;
}

/**
 * Reads `git grep -c -z -e ''`: how many lines each file has, by its path. A file with
 * no line, or one that is not text, is not in it.
 */
export function parseLineCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  const each = /([^\0]+)\0(\d+)\n/g;
  for (let found = each.exec(text); found !== null; found = each.exec(text)) {
    counts.set(found[1] ?? "", Number(found[2]));
  }
  return counts;
}

/** Where each file's part of a patch begins. */
const FILE_START = /^diff --/gm;
const PLAIN_START = "diff --git a/";

/** The path a file has now, from the lines its part of a patch begins with. */
function pathOfPart(part: string): string | null {
  if (!part.startsWith(PLAIN_START)) return null;
  const hunk = part.indexOf("\n@@ ");
  const head = (hunk === -1 ? part : part.slice(0, hunk)).split("\n");
  let old: string | null = null;
  for (const line of head) {
    if (line.startsWith("rename to ")) return line.slice(10);
    if (line.startsWith("copy to ")) return line.slice(8);
    // A path with a space in it is followed by a tab.
    if (line.startsWith("+++ b/")) return line.slice(6).replace(/\t$/, "");
    if (line.startsWith("--- a/")) old = line.slice(6).replace(/\t$/, "");
  }
  if (old !== null) return old;
  // No lines changed (a file that is not text, or only its mode): both names are in
  // the first line, and they are the same.
  const names = (head[0] ?? "").slice(PLAIN_START.length);
  const length = (names.length - 3) / 2;
  const path = names.slice(0, length);
  return Number.isInteger(length) && names.slice(length) === ` b/${path}` ? path : null;
}

/**
 * Cuts a patch of many files into each file's own, by the path the file has now, as
 * `git diff` of that file alone would have written it. A file whose path cannot be
 * told from its lines (git wrote it in quotes, or the file is in conflict) is left
 * out, and so is the last one of a patch that was cut short.
 */
export function splitFiles(patch: string, cutShort = false): Map<string, string> {
  const starts: number[] = [];
  FILE_START.lastIndex = 0;
  for (let found = FILE_START.exec(patch); found !== null; found = FILE_START.exec(patch)) {
    starts.push(found.index);
  }
  const files = new Map<string, string>();
  const whole = cutShort ? starts.length - 1 : starts.length;
  for (let at = 0; at < whole; at++) {
    const part = patch.slice(starts[at], starts[at + 1]);
    const path = pathOfPart(part);
    if (path !== null && path !== "" && !path.startsWith('"')) files.set(path, part);
  }
  return files;
}

/** A patch of one file, cut at its hunks. */
export interface SplitPatch {
  /** Everything before the first hunk: `diff --git`, modes, `---`, `+++`. */
  readonly header: string;
  readonly hunks: readonly (HunkInfo & { readonly text: string })[];
  readonly binary: boolean;
}

/** A short name for some text: the same text always has the same one. */
export function hash(text: string): string {
  // FNV-1a, in 32 bits, twice over with different seeds.
  let one = 0x811c9dc5;
  let two = 0x01000193;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    one = Math.imul(one ^ code, 0x01000193);
    two = Math.imul(two ^ code, 0x85ebca6b) + 0x9e3779b9;
  }
  return (one >>> 0).toString(36) + (two >>> 0).toString(36);
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/**
 * Cuts one file's patch at its hunks. A hunk's key comes from its lines and not from
 * where it is, so it stays the same while a change above it moves it down; two hunks
 * with the very same lines are told apart by their order.
 */
export function splitPatch(patch: string): SplitPatch {
  const lines = patch.split("\n");
  // The text ends with a line break, which leaves one empty piece.
  if (lines[lines.length - 1] === "") lines.pop();
  const first = lines.findIndex((line) => HUNK.test(line));
  const head = first === -1 ? lines : lines.slice(0, first);
  const binary = head.some(
    (line) => line.startsWith("Binary files ") || line.startsWith("GIT binary patch"),
  );
  const header = head.length === 0 ? "" : `${head.join("\n")}\n`;
  const hunks: (HunkInfo & { text: string })[] = [];
  if (first === -1) return { header, hunks, binary };
  const seen = new Map<string, number>();
  let at = first;
  while (at < lines.length) {
    const found = HUNK.exec(lines[at] ?? "");
    if (!found) break;
    let end = at + 1;
    while (end < lines.length && !HUNK.test(lines[end] ?? "")) end += 1;
    const body = lines.slice(at + 1, end);
    let added = 0;
    let removed = 0;
    for (const line of body) {
      if (line.startsWith("+")) added += 1;
      else if (line.startsWith("-")) removed += 1;
    }
    const base = hash(body.join("\n"));
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    hunks.push({
      key: count === 0 ? base : `${base}.${count}`,
      header: lines[at] ?? "",
      oldStart: Number(found[1]),
      oldLines: found[2] === undefined ? 1 : Number(found[2]),
      newStart: Number(found[3]),
      newLines: found[4] === undefined ? 1 : Number(found[4]),
      added,
      removed,
      text: `${lines.slice(at, end).join("\n")}\n`,
    });
    at = end;
  }
  return { header, hunks, binary };
}

/** A patch of some of a file's hunks, by their keys, in the file's order. */
export function patchOf(split: SplitPatch, keys: ReadonlySet<string>): string | null {
  const chosen = split.hunks.filter((hunk) => keys.has(hunk.key));
  if (chosen.length === 0) return null;
  return split.header + chosen.map((hunk) => hunk.text).join("");
}

/**
 * Both sides of a file, from a patch that was made with the whole file as its
 * context: the old side is the lines that stayed and those that went, the new side
 * those that stayed and those that came.
 */
export function sidesOf(patch: string): FileSides {
  const split = splitPatch(patch);
  if (split.hunks.length === 0) return { old: null, new: null };
  const old: string[] = [];
  const now: string[] = [];
  let oldEnds = true;
  let newEnds = true;
  for (const hunk of split.hunks) {
    const lines = hunk.text.split("\n").slice(1);
    if (lines[lines.length - 1] === "") lines.pop();
    let last: "old" | "new" | "both" = "both";
    for (const line of lines) {
      const mark = line[0];
      const text = line.slice(1);
      if (mark === "+") {
        now.push(text);
        last = "new";
      } else if (mark === "-") {
        old.push(text);
        last = "old";
      } else if (mark === "\\") {
        // "\ No newline at end of file" speaks of the line before it.
        if (last !== "new") oldEnds = false;
        if (last !== "old") newEnds = false;
      } else {
        old.push(text);
        now.push(text);
        last = "both";
      }
    }
  }
  const created = /^new file mode /m.test(split.header) || /^--- \/dev\/null$/m.test(split.header);
  const deleted =
    /^deleted file mode /m.test(split.header) || /^\+\+\+ \/dev\/null$/m.test(split.header);
  const whole = (lines: string[], ends: boolean) => lines.join("\n") + (ends ? "\n" : "");
  return {
    old: created ? null : whole(old, oldEnds),
    new: deleted ? null : whole(now, newEnds),
  };
}

/** The separators the history and the stashes are asked for with. */
export const FIELD = "\x1f";
export const RECORD = "\x1e";

/** The format `git stash list` is given, for `parseStashes`. */
export const STASH_FORMAT = ["%gd", "%at", "%gs"].join(FIELD) + RECORD;

/** Reads `git stash list --format=<STASH_FORMAT>`. */
export function parseStashes(text: string): Stash[] {
  const stashes: Stash[] = [];
  for (const record of text.split(RECORD)) {
    const [ref = "", time = "", ...message] = record.replace(/^\n+/, "").split(FIELD);
    const found = /^stash@\{(\d+)\}$/.exec(ref);
    if (!found) continue;
    stashes.push({
      ref,
      index: Number(found[1]),
      time: Number(time) || 0,
      message: message.join(FIELD),
    });
  }
  return stashes;
}

/** A path as it is shown and compared: with `/`, without one at its end. */
export function tidyPath(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  return slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
}

/** The last part of a path. */
export function baseName(path: string): string {
  const tidy = tidyPath(path);
  return tidy.slice(tidy.lastIndexOf("/") + 1) || tidy;
}

/** A worktree of a repository, as `git worktree list --porcelain -z` gives it. */
export interface Worktree {
  /** Its folder, with forward slashes. */
  readonly path: string;
  readonly branch: string | null;
  readonly head: string | null;
  /** Whether it is the repository's own, first, folder. */
  readonly main: boolean;
}

/** Reads `git worktree list --porcelain -z`. A bare repository's own entry is left out. */
export function parseWorktrees(text: string): Worktree[] {
  const found: Worktree[] = [];
  let path: string | null = null;
  let branch: string | null = null;
  let head: string | null = null;
  let bare = false;
  const end = () => {
    if (path !== null && !bare) found.push({ path: tidyPath(path), branch, head, main: found.length === 0 });
    path = null;
    branch = null;
    head = null;
    bare = false;
  };
  for (const field of text.split("\0")) {
    if (field === "") {
      end();
      continue;
    }
    const space = field.indexOf(" ");
    const key = space === -1 ? field : field.slice(0, space);
    const value = space === -1 ? "" : field.slice(space + 1);
    if (key === "worktree") {
      end();
      path = value;
    } else if (key === "HEAD") head = value.slice(0, 8);
    else if (key === "branch") branch = value.replace(/^refs\/heads\//, "");
    else if (key === "bare") bare = true;
  }
  end();
  return found;
}
