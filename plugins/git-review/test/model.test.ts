import { describe, expect, it } from "vitest";

import type { FileEntry } from "../src/shared.ts";
import { ago, fileState, matches, refOf, rowsOf, splitPath } from "../src/view/model.ts";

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
