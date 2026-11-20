import { describe, expect, it } from "vitest";

import {
  LOG_FORMAT,
  parseLog,
  parseNumstat,
  parseStashes,
  parseStatus,
  patchOf,
  sidesOf,
  splitPatch,
  STASH_FORMAT,
} from "../src/host/patch.ts";
import { noteText, reviewText } from "../src/host/review.ts";
import type { Note } from "../src/shared.ts";

const PATCH = `diff --git a/src/tax.rs b/src/tax.rs
index 1111111..2222222 100644
--- a/src/tax.rs
+++ b/src/tax.rs
@@ -1,4 +1,4 @@ pub fn tax
 fn tax() {
-    let a = 1;
+    let a = 2;
 }

@@ -20,3 +20,4 @@ pub fn total
 fn total() {
+    more();
 }

`;

describe("the status of the tree", () => {
  it("is read with its branch, and a file changed in both places is two entries", () => {
    const text = [
      "# branch.oid 1234567890abcdef",
      "# branch.head main",
      "# branch.upstream origin/main",
      "# branch.ab +2 -1",
      "1 MM N... 100644 100644 100644 aaa bbb src/both.rs",
      "1 A. N... 000000 100644 100644 aaa bbb new file.txt",
      "2 R. N... 100644 100644 100644 aaa bbb R100 to.rs",
      "from.rs",
      "u UU N... 100644 100644 100644 100644 a b c fight.rs",
      "? notes/untracked.md",
      "",
    ].join("\0");
    const status = parseStatus(text);
    expect(status).toMatchObject({ branch: "main", upstream: "origin/main", ahead: 2, behind: 1 });
    expect(status.files.map((file) => [file.path, file.status, file.staged])).toEqual([
      ["src/both.rs", "M", true],
      ["src/both.rs", "M", false],
      ["new file.txt", "A", true],
      ["to.rs", "R", true],
      ["fight.rs", "U", false],
      ["notes/untracked.md", "?", false],
    ]);
    expect(status.files[3]?.from).toBe("from.rs");
    expect(status.files[4]?.conflicted).toBe(true);
    expect(status.files[5]?.untracked).toBe(true);
  });

  it("knows a repository without a commit and a head that is on no branch", () => {
    const status = parseStatus("# branch.oid (initial)\0# branch.head (detached)\0");
    expect(status).toMatchObject({ oid: null, branch: null, upstream: null, files: [] });
  });

  it("counts lines by file, a renamed one under its new name, a binary one as none", () => {
    const counts = parseNumstat("3\t1\ta.rs\0-\t-\tlogo.png\x005\t0\t\0old.rs\0new.rs\0");
    expect(counts.get("a.rs")).toEqual({ added: 3, removed: 1, binary: false });
    expect(counts.get("logo.png")).toEqual({ added: 0, removed: 0, binary: true });
    expect(counts.get("new.rs")).toEqual({ added: 5, removed: 0, binary: false });
  });
});

describe("a patch", () => {
  it("is cut at its hunks, each with a key that does not depend on where it is", () => {
    const split = splitPatch(PATCH);
    expect(split.header).toContain("+++ b/src/tax.rs\n");
    expect(
      split.hunks.map((hunk) => [hunk.oldStart, hunk.newStart, hunk.added, hunk.removed]),
    ).toEqual([
      [1, 1, 1, 1],
      [20, 20, 1, 0],
    ]);
    // The same lines further down the file are the same hunk.
    const moved = splitPatch(PATCH.replace("@@ -20,3 +20,4 @@", "@@ -25,3 +25,4 @@"));
    expect(moved.hunks[1]?.key).toBe(split.hunks[1]?.key);
    expect(moved.hunks[1]?.newStart).toBe(25);
    // Two hunks with the very same lines are told apart.
    const twice = splitPatch(
      `${PATCH}@@ -40,3 +41,4 @@ pub fn total\n fn total() {\n+    more();\n }\n \n`,
    );
    expect(new Set(twice.hunks.map((hunk) => hunk.key)).size).toBe(3);
  });

  it("gives a patch of some of its hunks, in order, with the file's header", () => {
    const split = splitPatch(PATCH);
    const second = split.hunks[1]?.key ?? "";
    const one = patchOf(split, new Set([second]));
    expect(one?.startsWith(split.header)).toBe(true);
    expect(one).toContain("@@ -20,3 +20,4 @@");
    expect(one).not.toContain("@@ -1,4 +1,4 @@");
    expect(patchOf(split, new Set(["nothing"]))).toBeNull();
  });

  it("says a binary file is one, and has no hunks for it", () => {
    const split = splitPatch(
      "diff --git a/logo.png b/logo.png\nindex 1..2 100644\nBinary files a/logo.png and b/logo.png differ\n",
    );
    expect(split).toMatchObject({ binary: true, hunks: [] });
  });

  it("gives both sides of a file from a patch that holds all of it", () => {
    const whole = `diff --git a/a.txt b/a.txt
--- a/a.txt
+++ b/a.txt
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
\\ No newline at end of file
`;
    expect(sidesOf(whole)).toEqual({ old: "one\ntwo\nthree", new: "one\nTWO\nthree" });
    const created = `diff --git a/n.txt b/n.txt
new file mode 100644
--- /dev/null
+++ b/n.txt
@@ -0,0 +1,2 @@
+a
+b
`;
    expect(sidesOf(created)).toEqual({ old: null, new: "a\nb\n" });
  });
});

describe("the history and the stashes", () => {
  it("are read from the formats they are asked for with", () => {
    const fields = LOG_FORMAT.split("\x1f").length;
    expect(fields).toBe(7);
    const log =
      [
        "abc123",
        "abc",
        "p1 p2",
        "Ada",
        "1700000000",
        "HEAD -> refs/heads/main, tag: refs/tags/v1",
        "Merge it",
      ].join("\x1f") +
      "\x1e\n" +
      ["def456", "def", "", "Bo", "1600000000", "", "First"].join("\x1f") +
      "\x1e\n";
    expect(parseLog(log)).toEqual([
      {
        hash: "abc123",
        short: "abc",
        parents: ["p1", "p2"],
        author: "Ada",
        time: 1700000000,
        refs: ["HEAD -> refs/heads/main", "tag: refs/tags/v1"],
        subject: "Merge it",
      },
      {
        hash: "def456",
        short: "def",
        parents: [],
        author: "Bo",
        time: 1600000000,
        refs: [],
        subject: "First",
      },
    ]);
    expect(STASH_FORMAT).toContain("%gd");
    expect(parseStashes("stash@{0}\x1f1700000000\x1fWIP on main: abc Add\x1e\n")).toEqual([
      { ref: "stash@{0}", index: 0, time: 1700000000, message: "WIP on main: abc Add" },
    ]);
  });
});

describe("what an agent is sent", () => {
  const note: Note = {
    id: "n1",
    path: "src/tax.rs",
    staged: false,
    side: "additions",
    line: 12,
    kind: "question",
    text: "Why round here?",
    quote: "    tax.round()",
    sent: false,
    resolved: false,
    time: 0,
  };
  const repository = {
    root: "/r",
    name: "acme",
    branch: "main",
    head: "abc",
    upstream: null,
    ahead: 0,
    behind: 0,
    operation: null,
  };

  it("names each note's file and line, quotes the line, and lists what was rejected", () => {
    const text = reviewText(
      repository,
      [note, { ...note, id: "n2", kind: "change", line: 3, endLine: 5, text: "Rename it." }],
      [{ path: "src/tax.rs", hunks: splitPatch(PATCH).hunks.slice(0, 1) }],
    );
    expect(text).toContain("Review of your changes in acme (main):");
    expect(text).toContain("1. [Question] src/tax.rs:12");
    expect(text).toContain("    >     tax.round()");
    expect(text).toContain("2. [Change requested] src/tax.rs:3-5");
    expect(text).toContain("  - src/tax.rs @@ -1,4 +1,4 @@ pub fn tax");
    expect(text).toContain("answer the questions before changing anything");
  });

  it("asks for one note alone to be fixed or answered", () => {
    expect(noteText(repository, note)).toContain("Please answer this:");
    expect(noteText(null, { ...note, kind: "nit" })).toContain("Please fix this:");
  });
});
