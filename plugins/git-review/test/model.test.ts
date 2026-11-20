import { describe, expect, it } from "vitest";

import type { Commit, FileEntry } from "../src/shared.ts";
import { ago, fileState, graph, matches, refOf, rowsOf, splitPath } from "../src/view/model.ts";

function file(path: string, staged = false): FileEntry {
  return {
    path,
    status: "M",
    staged,
    untracked: false,
    conflicted: false,
    added: 1,
    removed: 0,
    binary: false,
  };
}

function commit(hash: string, parents: string[]): Commit {
  return { hash, short: hash, parents, subject: hash, author: "a", time: 0, refs: [] };
}

describe("how far a file's review has got", () => {
  it("goes from open through partly to all one way or mixed", () => {
    expect(fileState(undefined, 2)).toBe("open");
    expect(fileState({ a: "accepted" }, 2)).toBe("partial");
    expect(fileState({ a: "accepted", b: "accepted" }, 2)).toBe("accepted");
    expect(fileState({ a: "rejected", b: "rejected" }, 2)).toBe("rejected");
    expect(fileState({ a: "accepted", b: "rejected" }, 2)).toBe("mixed");
    // Before its hunks were counted, a marked file is not taken to be done.
    expect(fileState({ a: "accepted" }, 0)).toBe("partial");
  });
});

describe("the list of changed files", () => {
  const files = [file("src/b.rs"), file("README.md"), file("src/a.rs"), file("docs/x/y.md")];

  it("groups files by folder as a tree, folders first, and a closed folder hides its files", () => {
    const rows = rowsOf(files, true, new Set(), "Unstaged");
    expect(rows.map((row) => (row.kind === "folder" ? `[${row.dir}]` : row.file.path))).toEqual([
      "[docs/x]",
      "docs/x/y.md",
      "[src]",
      "src/a.rs",
      "src/b.rs",
      "README.md",
    ]);
    const closed = rowsOf(files, true, new Set(["Unstaged:src"]), "Unstaged");
    expect(closed.filter((row) => row.kind === "file")).toHaveLength(2);
  });

  it("is every file in order as a list", () => {
    const rows = rowsOf(files, false, new Set(), "Unstaged");
    expect(rows.every((row) => row.kind === "file" && row.depth === 1)).toBe(true);
    expect(rows).toHaveLength(4);
  });

  it("is filtered by any part of the path, whatever the case", () => {
    expect(matches("src/Billing/tax.rs", "billing")).toBe(true);
    expect(matches("src/tax.rs", "  ")).toBe(true);
    expect(matches("src/tax.rs", "docs")).toBe(false);
    expect(splitPath("a/b/c.rs")).toEqual({ dir: "a/b", name: "c.rs" });
    expect(splitPath("c.rs")).toEqual({ dir: "", name: "c.rs" });
  });
});

describe("the graph of the history", () => {
  it("keeps one line in one lane", () => {
    const rows = graph([commit("c", ["b"]), commit("b", ["a"]), commit("a", [])]);
    expect(rows.map((row) => row.lane)).toEqual([0, 0, 0]);
    expect(rows[2]?.out).toEqual([]);
  });

  it("gives a merged branch a lane of its own until it joins again", () => {
    // m merges x into the line a - b; x was made from a.
    const rows = graph([
      commit("m", ["b", "x"]),
      commit("b", ["a"]),
      commit("x", ["a"]),
      commit("a", []),
    ]);
    expect(rows[0]).toMatchObject({ lane: 0, out: [0, 1] });
    expect(rows[1]).toMatchObject({ lane: 0, through: [1] });
    expect(rows[2]?.lane).toBe(1);
    // Both lanes come into the commit they were made from.
    expect(rows[3]).toMatchObject({ lane: 0, into: [0] });
    expect(rows[2]?.out).toEqual([0]);
  });
});

describe("small things", () => {
  it("says how long ago in a few characters", () => {
    expect(ago(100, 130)).toBe("now");
    expect(ago(0, 5 * 60)).toBe("5m");
    expect(ago(0, 3 * 3600)).toBe("3h");
    expect(ago(0, 2 * 86400)).toBe("2d");
    expect(ago(0, 21 * 86400)).toBe("3w");
    expect(ago(0, 400 * 86400)).toBe("1y");
  });

  it("tells the kinds of names a commit has apart", () => {
    expect(refOf("HEAD -> refs/heads/main")).toEqual({ kind: "head", name: "main" });
    expect(refOf("refs/heads/feature/x")).toEqual({ kind: "branch", name: "feature/x" });
    expect(refOf("refs/remotes/origin/main")).toEqual({ kind: "remote", name: "origin/main" });
    expect(refOf("tag: refs/tags/v1")).toEqual({ kind: "tag", name: "v1" });
  });
});
