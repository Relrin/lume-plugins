import { describe, expect, it } from "vitest";

import { LOG_FIELD, LOG_RECORD } from "../src/shared.ts";
import { type Edge, Graph, NODE, OPEN } from "../src/view/graph.ts";
import { LogReader } from "../src/view/log.ts";

type History = readonly (readonly [string, ...string[]])[];

function laid(history: History, kept?: string): Graph {
  const graph = new Graph();
  if (kept !== undefined) graph.reserve();
  for (const [hash, ...parents] of history) graph.add(hash, parents, hash === kept);
  return graph;
}

function lanes(graph: Graph): number[] {
  return Array.from({ length: graph.rows }, (_, row) => graph.laneOf(row));
}

function edges(graph: Graph): Edge[] {
  return Array.from({ length: graph.edgeCount }, (_, at) => graph.edge(at));
}

function seen(graph: Graph, first: number, last: number): string[] {
  const found: string[] = [];
  graph.edgesIn(first, last, (childRow, parentRow) => found.push(`${childRow}>${parentRow}`));
  return found.sort();
}

describe("where commits sit in the graph", () => {
  it("keeps one line in one lane", () => {
    const graph = laid([["c", "b"], ["b", "a"], ["a"]]);
    expect(lanes(graph)).toEqual([0, 0, 0]);
    expect(graph.width).toBe(1);
    expect(graph.kindOf(2)).toBe(NODE.root);
    expect(edges(graph)).toEqual([
      { childRow: 0, parentRow: 1, childLane: 0, viaLane: 0, parentLane: 0 },
      { childRow: 1, parentRow: 2, childLane: 0, viaLane: 0, parentLane: 0 },
    ]);
  });

  it("gives a merged branch a lane of its own until the commit it grew from", () => {
    // m merges x into the line a - b; x was made from a.
    const graph = laid([["m", "b", "x"], ["b", "a"], ["x", "a"], ["a"]]);
    expect(lanes(graph)).toEqual([0, 0, 1, 0]);
    expect(graph.kindOf(0)).toBe(NODE.merge);
    expect(edges(graph)).toEqual([
      { childRow: 0, parentRow: 1, childLane: 0, viaLane: 0, parentLane: 0 },
      // The merge turns into the second lane at its own row.
      { childRow: 0, parentRow: 2, childLane: 0, viaLane: 1, parentLane: 1 },
      { childRow: 1, parentRow: 3, childLane: 0, viaLane: 0, parentLane: 0 },
      // The branch runs down its own lane and turns into the first at its parent's row.
      { childRow: 2, parentRow: 3, childLane: 1, viaLane: 1, parentLane: 0 },
    ]);
  });

  it("joins a merge to the lane that already leads to what is merged", () => {
    // t is the tip of a branch from a; m, older than t, merges a.
    const graph = laid([["t", "a"], ["m", "b", "a"], ["b"], ["a"]]);
    expect(lanes(graph)).toEqual([0, 1, 1, 0]);
    expect(graph.edge(2)).toEqual({
      childRow: 1,
      parentRow: 3,
      childLane: 1,
      viaLane: 0,
      parentLane: 0,
    });
    expect(graph.width).toBe(2);
  });

  it("takes the leftmost free lane for a new branch, so the graph stays narrow", () => {
    const graph = laid([
      ["a2", "a1"],
      ["b1", "r"],
      ["a1", "r"],
      ["r"],
      // Both lanes are free again below r.
      ["z1", "z0"],
      ["z0"],
    ]);
    expect(lanes(graph)).toEqual([0, 1, 0, 0, 0, 0]);
    expect(graph.width).toBe(2);
  });

  it("keeps the first lane for the commit that is checked out", () => {
    // Two branches are newer than the one that is checked out, h.
    const graph = laid([["x", "h"], ["y", "h"], ["h", "g"], ["g"]], "h");
    expect(lanes(graph)).toEqual([1, 2, 0, 0]);
    expect(graph.edge(0)).toMatchObject({ viaLane: 1, parentRow: 2, parentLane: 0 });
    expect(graph.edge(1)).toMatchObject({ viaLane: 2, parentRow: 2, parentLane: 0 });
  });

  it("leaves a line open while its parent was not read", () => {
    const graph = laid([
      ["c", "b"],
      ["b", "a"],
    ]);
    expect(graph.edge(1)).toMatchObject({ childRow: 1, parentRow: OPEN, parentLane: OPEN });
    graph.add("a", []);
    expect(graph.edge(1)).toMatchObject({ parentRow: 2, parentLane: 0 });
  });
});

describe("the lines that cross a stretch of rows", () => {
  /** A long line with a branch that leaves it at row 3 and comes back at row 150. */
  function long(): Graph {
    const history: (readonly [string, ...string[]])[] = [];
    history.push(["m0", "m1"], ["m1", "m2"], ["m2", "m3"], ["m3", "m4", "side"]);
    for (let at = 4; at < 150; at++) history.push([`m${at}`, `m${at + 1}`]);
    history.push(["side", "m150"]);
    for (let at = 150; at < 200; at++) history.push([`m${at}`, `m${at + 1}`]);
    return laid(history);
  }

  it("are those that start, end or pass there, and no others", () => {
    const graph = long();
    const all = edges(graph);
    for (const [first, last] of [
      [0, 2],
      [3, 3],
      [40, 70],
      [64, 64],
      [100, 149],
      [150, 151],
      [190, 400],
    ] as const) {
      const expected = all
        .filter(
          (edge) =>
            edge.childRow <= Math.min(last, graph.rows - 1) &&
            (edge.parentRow === OPEN || edge.parentRow >= first),
        )
        .map((edge) => `${edge.childRow}>${edge.parentRow}`)
        .sort();
      expect(seen(graph, first, last)).toEqual(expected);
    }
  });

  it("include the long line far from where it starts", () => {
    const graph = long();
    // The merge at row 3 reaches the branch's commit at row 150.
    expect(seen(graph, 90, 95)).toContain("3>150");
    expect(seen(graph, 152, 160)).not.toContain("3>150");
  });

  it("are none outside what was placed", () => {
    const graph = long();
    expect(seen(graph, 500, 600)).toEqual([]);
    expect(seen(new Graph(), 0, 10)).toEqual([]);
  });
});

describe("git's log, read as it arrives", () => {
  const record = (fields: string[]) => `${fields.join(LOG_FIELD)}${LOG_RECORD}\n`;
  const text =
    record(["c".repeat(40), `${"b".repeat(40)} ${"x".repeat(40)}`, "Mira", "300", "", "Merge"]) +
    record([
      "b".repeat(40),
      "a".repeat(40),
      "Jonas Ünal",
      "200",
      "HEAD -> refs/heads/main, tag: refs/tags/v1",
      `A subject with ${LOG_FIELD} in it — and more`,
    ]) +
    record(["a".repeat(40), "", "Mira", "100", "", ""]);

  it("gives each commit once it is whole, wherever the pieces end", () => {
    const bytes = new TextEncoder().encode(text);
    for (const size of [1, 7, 64, bytes.length]) {
      const reader = new LogReader();
      const commits = [];
      for (let at = 0; at < bytes.length; at += size) {
        commits.push(...reader.push(bytes.subarray(at, at + size)));
      }
      commits.push(...reader.end());
      expect(commits).toEqual([
        {
          hash: "c".repeat(40),
          short: "ccccccc",
          parents: ["b".repeat(40), "x".repeat(40)],
          author: "Mira",
          time: 300,
          refs: [],
          subject: "Merge",
        },
        {
          hash: "b".repeat(40),
          short: "bbbbbbb",
          parents: ["a".repeat(40)],
          author: "Jonas Ünal",
          time: 200,
          refs: ["HEAD -> refs/heads/main", "tag: refs/tags/v1"],
          subject: `A subject with ${LOG_FIELD} in it — and more`,
        },
        {
          hash: "a".repeat(40),
          short: "aaaaaaa",
          parents: [],
          author: "Mira",
          time: 100,
          refs: [],
          subject: "",
        },
      ]);
    }
  });

  it("leaves out what is no commit", () => {
    const reader = new LogReader();
    expect(reader.push(new TextEncoder().encode(`junk${LOG_RECORD}`))).toEqual([]);
    expect(reader.end()).toEqual([]);
  });
});
