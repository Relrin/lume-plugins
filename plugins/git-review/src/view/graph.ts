/**
 * Where the commits of the history sit in its graph.
 *
 * Commits are given newest first, a child always before its parents, as git writes
 * them. Each takes a row and a lane, and a line joins it to each of its parents. A
 * branch keeps its lane from its tip to the commit it grew from, so lines run straight
 * and only turn where a branch leaves or joins another:
 *
 * - a commit's line to its first parent runs down the commit's own lane;
 * - a line to another parent (a merge) turns at the commit's row into the lane that
 *   already waits for that parent, or into a free lane of its own;
 * - a commit sits in the leftmost of the lanes that wait for it, and the others turn
 *   into it at its row;
 * - a lane is free again below the commit it waited for, and the leftmost free lane is
 *   the one taken next, so the graph stays narrow.
 *
 * Nothing is worked out twice: a commit is placed once, in the time it takes to look
 * at its parents, and more commits are added to the end as they are read. What is kept
 * is flat arrays of numbers, and the lines that cross a stretch of rows are found
 * without looking at the rest, so drawing costs what is on show and not what is loaded.
 */

/** A line that is not ended yet: its parent was not read. */
export const OPEN = -1;

/** How many rows lie between the places where the lines that cross a row are noted. */
const STRIDE = 32;

/** What the lane that is kept for a commit to come waits for: no commit's name. */
const KEPT = "";

/** The numbers kept of each line. */
const FIELDS = 5;
const CHILD_ROW = 0;
const PARENT_ROW = 1;
const CHILD_LANE = 2;
const VIA_LANE = 3;
const PARENT_LANE = 4;

/** What kind of commit a row holds, which decides how its node is drawn. */
export const NODE = { plain: 0, merge: 1, root: 2 } as const;

/** One line of the graph, from a commit down to one of its parents. */
export interface Edge {
  readonly childRow: number;
  /** The parent's row, or `OPEN` while the parent was not read. */
  readonly parentRow: number;
  readonly childLane: number;
  /** The lane its upright part runs in. */
  readonly viaLane: number;
  /** The parent's lane, or `OPEN`. */
  readonly parentLane: number;
}

function grown(old: Int32Array<ArrayBuffer>, least: number): Int32Array<ArrayBuffer> {
  let size = Math.max(old.length, 256);
  while (size < least) size *= 2;
  const next = new Int32Array(size);
  next.set(old);
  return next;
}

export class Graph {
  /** How many commits were placed. */
  rows = 0;
  /** How many lanes the widest row needs. */
  width = 0;

  /** The lane of each row's commit. */
  #lane = new Int32Array(256);
  /** What kind of node each row has. */
  #kind = new Uint8Array(256);
  /** The first line that starts at each row or below it. */
  #firstEdge = new Int32Array(256);
  #edges = new Int32Array(256 * FIELDS);
  #edgeCount = 0;

  /** The commit each lane waits for; null where the lane is free. */
  readonly #lanes: (string | null)[] = [];
  /** The lowest lane that may be free: none below it is. */
  #free = 0;
  /** Whether the first lane is still kept for a commit to come. */
  #kept = false;
  /** The lanes that wait for a commit, and the lines that are open to it. */
  readonly #waiting = new Map<string, { lanes: number[]; edges: number[] }>();
  /** The lines that are open, noted at every `STRIDE` rows. */
  readonly #open = new Set<number>();
  readonly #crossing: Int32Array[] = [];

  /**
   * Keeps the first lane for a commit that is still to come, the one `add` is told is
   * `kept`, so that the branch that is checked out runs down the left of the graph
   * whatever is newer than it.
   */
  reserve(): void {
    if (this.rows > 0 || this.#lanes.length > 0) return;
    this.#lanes.push(KEPT);
    this.#kept = true;
    this.#free = 1;
  }

  #take(): number {
    const lanes = this.#lanes;
    let lane = this.#free;
    while (lane < lanes.length && lanes[lane] !== null) lane += 1;
    this.#free = lane + 1;
    return lane;
  }

  #release(lane: number): void {
    this.#lanes[lane] = null;
    if (lane < this.#free) this.#free = lane;
  }

  #hold(lane: number, hash: string): void {
    const lanes = this.#lanes;
    while (lanes.length <= lane) lanes.push(null);
    lanes[lane] = hash;
    if (lane + 1 > this.width) this.width = lane + 1;
  }

  #edge(childRow: number, childLane: number, viaLane: number): number {
    const at = this.#edgeCount * FIELDS;
    if (at + FIELDS > this.#edges.length) this.#edges = grown(this.#edges, at + FIELDS);
    const edges = this.#edges;
    edges[at + CHILD_ROW] = childRow;
    edges[at + PARENT_ROW] = OPEN;
    edges[at + CHILD_LANE] = childLane;
    edges[at + VIA_LANE] = viaLane;
    edges[at + PARENT_LANE] = OPEN;
    this.#open.add(this.#edgeCount);
    return this.#edgeCount++;
  }

  /**
   * Places the next commit, which is older than every one placed before. `kept` says
   * it is the commit the first lane was kept for.
   */
  add(hash: string, parents: readonly string[], kept = false): void {
    const row = this.rows;
    if (row + 2 > this.#lane.length) {
      this.#lane = grown(this.#lane, row + 2);
      this.#firstEdge = grown(this.#firstEdge, row + 2);
      const kinds = new Uint8Array(this.#lane.length);
      kinds.set(this.#kind);
      this.#kind = kinds;
    }
    if (row % STRIDE === 0) this.#crossing.push(Int32Array.from(this.#open));

    // Its lane: the leftmost that waits for it, or a free one for the tip of a branch.
    const waited = this.#waiting.get(hash);
    const claims = kept && this.#kept;
    let lane: number;
    if (claims) {
      this.#kept = false;
      this.#release(0);
      lane = 0;
    } else if (waited) {
      lane = waited.lanes[0] ?? 0;
      for (const one of waited.lanes) if (one < lane) lane = one;
    } else {
      lane = this.#take();
    }
    if (waited) {
      const edges = this.#edges;
      for (const edge of waited.edges) {
        edges[edge * FIELDS + PARENT_ROW] = row;
        edges[edge * FIELDS + PARENT_LANE] = lane;
        this.#open.delete(edge);
      }
      for (const one of waited.lanes) this.#release(one);
      this.#waiting.delete(hash);
    }
    if (lane + 1 > this.width) this.width = lane + 1;
    this.#lane[row] = lane;
    this.#kind[row] =
      parents.length === 0 ? NODE.root : parents.length > 1 ? NODE.merge : NODE.plain;
    this.#firstEdge[row] = this.#edgeCount;

    for (let at = 0; at < parents.length; at++) {
      const parent = parents[at];
      if (parent === undefined) continue;
      let held = this.#waiting.get(parent);
      let via: number;
      if (at === 0) {
        // The branch goes on down the commit's own lane.
        via = lane;
        if (!held) {
          held = { lanes: [], edges: [] };
          this.#waiting.set(parent, held);
        }
        if (this.#lanes[lane] !== parent) {
          this.#hold(lane, parent);
          if (this.#free === lane) this.#free = lane + 1;
          held.lanes.push(lane);
        }
      } else if (held && held.lanes.length > 0) {
        // What is merged already has a lane that leads to it.
        via = held.lanes[0] ?? lane;
      } else {
        via = this.#take();
        this.#hold(via, parent);
        if (!held) {
          held = { lanes: [], edges: [] };
          this.#waiting.set(parent, held);
        }
        held.lanes.push(via);
      }
      held.edges.push(this.#edge(row, lane, via));
    }

    // A commit with no parent leaves its lane free at once.
    if ((this.#lanes[lane] ?? null) === null && lane < this.#free) this.#free = lane;

    this.rows = row + 1;
    this.#firstEdge[this.rows] = this.#edgeCount;
  }

  laneOf(row: number): number {
    return this.#lane[row] ?? 0;
  }

  kindOf(row: number): number {
    return this.#kind[row] ?? NODE.plain;
  }

  /** How many lines there are in all. */
  get edgeCount(): number {
    return this.#edgeCount;
  }

  edge(index: number): Edge {
    const at = index * FIELDS;
    const edges = this.#edges;
    return {
      childRow: edges[at + CHILD_ROW] ?? 0,
      parentRow: edges[at + PARENT_ROW] ?? OPEN,
      childLane: edges[at + CHILD_LANE] ?? 0,
      viaLane: edges[at + VIA_LANE] ?? 0,
      parentLane: edges[at + PARENT_LANE] ?? OPEN,
    };
  }

  /**
   * Calls `visit` with every line that has some part in the rows from `first` to
   * `last`, and no other: the lines that crossed the last noted row before `first`
   * and still reach it, and those that start between there and `last`.
   */
  edgesIn(
    first: number,
    last: number,
    visit: (
      childRow: number,
      parentRow: number,
      childLane: number,
      viaLane: number,
      parentLane: number,
    ) => void,
  ): void {
    if (this.rows === 0 || last < 0 || first >= this.rows) return;
    const from = Math.max(0, first);
    const to = Math.min(last, this.rows - 1);
    const edges = this.#edges;
    const give = (edge: number) => {
      const at = edge * FIELDS;
      const parentRow = edges[at + PARENT_ROW] ?? OPEN;
      if (parentRow !== OPEN && parentRow < from) return;
      visit(
        edges[at + CHILD_ROW] ?? 0,
        parentRow,
        edges[at + CHILD_LANE] ?? 0,
        edges[at + VIA_LANE] ?? 0,
        edges[at + PARENT_LANE] ?? OPEN,
      );
    };
    const noted = Math.floor(from / STRIDE);
    const crossing = this.#crossing[noted];
    if (crossing) for (let at = 0; at < crossing.length; at++) give(crossing[at] ?? 0);
    const start = this.#firstEdge[noted * STRIDE] ?? 0;
    const end = this.#firstEdge[to + 1] ?? this.#edgeCount;
    for (let edge = start; edge < end; edge++) give(edge);
  }
}
