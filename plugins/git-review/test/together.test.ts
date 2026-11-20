import { describe, expect, it } from "vitest";

import { parseLineCounts, splitFiles, splitPatch } from "../src/host/patch.ts";

const CHANGED = `diff --git a/src/tax.rs b/src/tax.rs
index 1111111..2222222 100644
--- a/src/tax.rs
+++ b/src/tax.rs
@@ -1,3 +1,3 @@
 fn tax() {
-    1
+    2
 }
`;

const SPACED = `diff --git a/docs/read me.md b/docs/read me.md
index 1111111..2222222 100644
--- a/docs/read me.md\t
+++ b/docs/read me.md\t
@@ -1 +1 @@
-old
+new
`;

const RENAMED = `diff --git a/src/old.rs b/src/new.rs
similarity index 90%
rename from src/old.rs
rename to src/new.rs
index 1111111..2222222 100644
--- a/src/old.rs
+++ b/src/new.rs
@@ -1 +1 @@
-diff --git a/x b/x
+diff --git a/y b/y
`;

const DELETED = `diff --git a/gone.txt b/gone.txt
deleted file mode 100644
index 1111111..0000000
--- a/gone.txt
+++ /dev/null
@@ -1 +0,0 @@
-bye
`;

const ADDED = `diff --git a/fresh.txt b/fresh.txt
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/fresh.txt
@@ -0,0 +1 @@
+hello
`;

const NOT_TEXT = `diff --git a/art/logo b/art.png b/art/logo b/art.png
index 1111111..2222222 100644
Binary files a/art/logo b/art.png and b/art/logo b/art.png differ
`;

const MODE = `diff --git a/run.sh b/run.sh
old mode 100644
new mode 100755
`;

const QUOTED = `diff --git "a/we\\"ird.txt" "b/we\\"ird.txt"
index 1111111..2222222 100644
--- "a/we\\"ird.txt"
+++ "b/we\\"ird.txt"
@@ -1 +1 @@
-a
+b
`;

const CONFLICT = `diff --cc both.txt
index 1111111,2222222..0000000
--- a/both.txt
+++ b/both.txt
@@@ -1,1 -1,1 +1,5 @@@
++<<<<<<< HEAD
 +ours
++=======
+ theirs
++>>>>>>> other
`;

describe("a patch of many files, cut into each file's own", () => {
  const all = CHANGED + SPACED + RENAMED + DELETED + ADDED + NOT_TEXT + MODE + QUOTED + CONFLICT;
  const files = splitFiles(all);

  it("gives each file the patch git would have written for it alone", () => {
    expect(files.get("src/tax.rs")).toBe(CHANGED);
    expect(files.get("docs/read me.md")).toBe(SPACED);
    expect(files.get("gone.txt")).toBe(DELETED);
    expect(files.get("fresh.txt")).toBe(ADDED);
    expect(splitPatch(files.get("src/tax.rs") ?? "").hunks).toHaveLength(1);
  });

  it("names a renamed file by its new path, and is not misled by its lines", () => {
    expect(files.get("src/new.rs")).toBe(RENAMED);
    expect(files.has("src/old.rs")).toBe(false);
    expect(files.has("y")).toBe(false);
  });

  it("finds the path of a file that has no changed lines", () => {
    expect(files.get("art/logo b/art.png")).toBe(NOT_TEXT);
    expect(files.get("run.sh")).toBe(MODE);
  });

  it("leaves out what it cannot name: a quoted path, a file in conflict", () => {
    expect([...files.keys()].sort()).toEqual([
      "art/logo b/art.png",
      "docs/read me.md",
      "fresh.txt",
      "gone.txt",
      "run.sh",
      "src/new.rs",
      "src/tax.rs",
    ]);
  });

  it("leaves out the last file of a patch that was cut short", () => {
    const cut = splitFiles(CHANGED + ADDED.slice(0, 60), true);
    expect([...cut.keys()]).toEqual(["src/tax.rs"]);
    expect(splitFiles("", true).size).toBe(0);
  });
});

describe("the lines of untracked files, counted together", () => {
  it("are read by path, spaces and line breaks in a path and all", () => {
    const counts = parseLineCounts("fresh.txt\x001\nno newline.txt\x003\nodd\nname.txt\x0012\n");
    expect([...counts]).toEqual([
      ["fresh.txt", 1],
      ["no newline.txt", 3],
      ["odd\nname.txt", 12],
    ]);
    expect(parseLineCounts("").size).toBe(0);
  });
});
