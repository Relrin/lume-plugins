/**
 * What the views work out from a snapshot before they draw: how far a file's review
 * has got, how the changed files are grouped, where the commits of the history sit in
 * its graph. Nothing here touches the page, so all of it is tested with plain objects.
 */

import { type Commit, type FileEntry, type Mark, markKey, type Snapshot } from "../shared.ts";

/** How far the review of a file has got. */
export type FileState = "open" | "partial" | "accepted" | "rejected" | "mixed";

/** A file's state, from the marks its hunks have and how many hunks it has. */
export function fileState(
  marks: Readonly<Record<string, Mark>> | undefined,
  hunks: number,
): FileState {
  const decided = Object.values(marks ?? {});
  if (decided.length === 0) return "open";
  // A file whose hunks were not counted yet is taken to have more than were marked.
  if (hunks === 0 || decided.length < hunks) return "partial";
  if (decided.every((mark) => mark === "accepted")) return "accepted";
  if (decided.every((mark) => mark === "rejected")) return "rejected";
  return "mixed";
}

export function stateOf(snapshot: Snapshot, file: Pick<FileEntry, "path" | "staged">): FileState {
  const key = markKey(file.path, file.staged);
  return fileState(snapshot.marks[key], snapshot.hunks[key] ?? 0);
}

/** Whether a file still has something to look at. */
export function toReview(state: FileState): boolean {
  return state === "open" || state === "partial";
}

/** The counts the review's footer gives. */
export interface Progress {
  readonly reviewed: number;
  readonly total: number;
  readonly rejected: number;
  readonly pending: number;
}

export function progress(snapshot: Snapshot): Progress {
  // A file git does not know yet has nothing to compare: it is not part of the review.
  const files = snapshot.files.filter((file) => !file.untracked || snapshot.marks[keyFor(file)]);
  let rejected = 0;
  for (const marks of Object.values(snapshot.marks)) {
    rejected += Object.values(marks).filter((mark) => mark === "rejected").length;
  }
  return {
    reviewed: files.filter((file) => !toReview(stateOf(snapshot, file))).length,
    total: files.length,
    rejected,
    pending: snapshot.notes.filter((note) => !note.sent && !note.resolved).length,
  };
}

export function keyFor(file: Pick<FileEntry, "path" | "staged">): string {
  return markKey(file.path, file.staged);
}

/** A path's folder, without a `/` at its end, and its name. */
export function splitPath(path: string): { readonly dir: string; readonly name: string } {
  const at = path.lastIndexOf("/");
  return at === -1 ? { dir: "", name: path } : { dir: path.slice(0, at), name: path.slice(at + 1) };
}

/** A row of the list of changed files. */
export type Row =
  | { readonly kind: "folder"; readonly dir: string; readonly files: readonly FileEntry[] }
  | { readonly kind: "file"; readonly file: FileEntry; readonly depth: 1 | 2 };

/**
 * The rows of one section. As a tree, files are grouped by the folder they are in,
 * the folders in order and the files at the top of the repository after them; as a
 * list, every file is a row with its folder after its name.
 */
export function rowsOf(
  files: readonly FileEntry[],
  tree: boolean,
  closed: ReadonlySet<string>,
  section: string,
): Row[] {
  const sorted = [...files].sort((a, b) => a.path.localeCompare(b.path));
  if (!tree) return sorted.map((file) => ({ kind: "file", file, depth: 1 }));
  const folders = new Map<string, FileEntry[]>();
  for (const file of sorted) {
    const { dir } = splitPath(file.path);
    const held = folders.get(dir);
    if (held) held.push(file);
    else folders.set(dir, [file]);
  }
  const rows: Row[] = [];
  const dirs = [...folders.keys()].filter((dir) => dir !== "").sort((a, b) => a.localeCompare(b));
  for (const dir of dirs) {
    const inside = folders.get(dir) ?? [];
    rows.push({ kind: "folder", dir, files: inside });
    if (!closed.has(`${section}:${dir}`)) {
      for (const file of inside) rows.push({ kind: "file", file, depth: 2 });
    }
  }
  for (const file of folders.get("") ?? []) rows.push({ kind: "file", file, depth: 1 });
  return rows;
}

/** Whether a path has `query` in it, whatever the case. */
export function matches(path: string, query: string): boolean {
  return query.trim() === "" || path.toLowerCase().includes(query.trim().toLowerCase());
}

/** How long ago, in a few characters: `now`, `5m`, `3h`, `2d`, `3w`, `4mo`, `2y`. */
export function ago(time: number, now: number): string {
  const seconds = Math.max(0, now - time);
  if (seconds < 60) return "now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  if (days < 30) return `${Math.floor(days / 7)}w`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}

/** One commit's place in the graph. */
export interface GraphRow {
  /** The lane its node is in. */
  readonly lane: number;
  /** The lanes that pass through the row from above to below, without stopping. */
  readonly through: readonly number[];
  /** The lanes that come in from above and end at the node. */
  readonly into: readonly number[];
  /** The lanes that leave the node downwards: one for each parent. */
  readonly out: readonly number[];
  /** How many lanes the row is wide. */
  readonly width: number;
}

/**
 * Lays the commits out in lanes, newest first as git gives them. Each lane waits for
 * one commit; a commit takes the first lane that waits for it, its first parent keeps
 * that lane, and its other parents take lanes of their own.
 */
export function graph(commits: readonly Commit[]): GraphRow[] {
  /** The commit each lane waits for; null where a lane is free. */
  let lanes: (string | null)[] = [];
  const rows: GraphRow[] = [];
  for (const commit of commits) {
    const waiting = lanes.flatMap((hash, lane) => (hash === commit.hash ? [lane] : []));
    let lane = waiting[0];
    if (lane === undefined) {
      const free = lanes.indexOf(null);
      lane = free === -1 ? lanes.length : free;
    }
    const before = [...lanes];
    const next = [...lanes];
    for (const one of waiting) next[one] = null;
    while (next.length <= lane) next.push(null);
    const out: number[] = [];
    commit.parents.forEach((parent, at) => {
      // A parent another lane already waits for is joined there.
      const held = next.indexOf(parent);
      if (held !== -1) {
        out.push(held);
        return;
      }
      let to = at === 0 ? lane : next.indexOf(null);
      if (to === -1 || to === undefined) to = next.length;
      next[to] = parent;
      out.push(to);
    });
    const through = before.flatMap((hash, at) =>
      hash !== null && hash !== commit.hash && next[at] === hash ? [at] : [],
    );
    while (next.length > 0 && next[next.length - 1] === null) next.pop();
    rows.push({
      lane,
      through,
      into: waiting,
      out,
      width: Math.max(before.length, next.length, lane + 1),
    });
    lanes = next;
  }
  return rows;
}

/** What kind of name a ref of the history is, and the name to show. */
export function refOf(ref: string): {
  readonly kind: "head" | "branch" | "remote" | "tag";
  readonly name: string;
} {
  const short = (full: string) => full.replace(/^refs\/(heads|remotes|tags)\//, "");
  if (ref.startsWith("HEAD -> ")) return { kind: "head", name: short(ref.slice(8)) };
  if (ref === "HEAD") return { kind: "head", name: "HEAD" };
  if (ref.startsWith("tag: ")) return { kind: "tag", name: short(ref.slice(5)) };
  if (ref.startsWith("refs/remotes/")) return { kind: "remote", name: short(ref) };
  return { kind: "branch", name: short(ref) };
}

/** `1 file`, `3 files`. */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
