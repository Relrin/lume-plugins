// The review by agent session, through the plugin's code: which session changed which
// file, how each one's review stands for other plugins, and opening the review on one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CALLS, type ReviewState, type Snapshot } from "../src/shared.ts";
import { type FakeLume, installLume, type Run, settle } from "./support/lume.ts";

let fake: FakeLume;

const ROOT = "/home/me/proj";
const STATUS = [
  "# branch.oid 0123456789abcdef",
  "# branch.head main",
  "1 .M N... 100644 100644 100644 aaa bbb src/a.rs",
  "1 .M N... 100644 100644 100644 aaa bbb src/b.rs",
  "1 .M N... 100644 100644 100644 aaa bbb Cargo.lock",
  "",
].join("\0");

function patch(path: string): string {
  return [
    `diff --git a/${path} b/${path}`,
    "index 1111111..2222222 100644",
    `--- a/${path}`,
    `+++ b/${path}`,
    "@@ -1,2 +1,2 @@",
    " keep",
    "-old",
    "+new",
    "",
  ].join("\n");
}

function repository(run: Run): { stdout?: string; code?: number } {
  const [verb, ...rest] = run.args;
  if (verb === "rev-parse" && rest[0] === "--show-toplevel") return { stdout: `${ROOT}\n` };
  if (verb === "status") return { stdout: STATUS };
  if (verb === "diff" && rest.includes("--patch")) {
    const path = rest[rest.length - 1] ?? "";
    return { stdout: patch(path) };
  }
  if (verb === "diff") return { stdout: "" };
  return {};
}

async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(5);
}

beforeEach(() => {
  fake = installLume(repository, [{ session: "s1", pane: "p1", cwd: ROOT }]);
  fake.agentSessions = [
    {
      key: "c1",
      label: "Claude Code",
      agent: "claude",
      title: "Fix rounding",
      state: "done",
      cwd: ROOT,
      touched: [`${ROOT}/src/a.rs`, `${ROOT}/src/b.rs`],
      subs: [{ key: "t1", title: "Audit tests", state: "done", touched: [`${ROOT}/src/b.rs`] }],
    },
  ];
});

afterEach(async () => {
  fake.closeView();
  await settle(60);
});

describe("the review by session", () => {
  it("says each source's files in the snapshot", async () => {
    await start();
    const snap = await fake.call<Snapshot>(CALLS.snapshot);
    expect(snap.sources.map((one) => [one.key, one.files])).toEqual([
      ["c1", ["src/a.rs"]],
      ["c1#t1", ["src/b.rs"]],
    ]);
    expect(snap.filter).toBeNull();
  });

  it("tells other plugins how each source's review stands, and whether the review is open", async () => {
    await start();
    let state = await fake.serve<ReviewState>("review.state");
    expect(state).toEqual({
      open: false,
      filter: null,
      sessions: [
        { key: "c1", root: ROOT, files: 1, open: 1 },
        { key: "c1#t1", root: ROOT, files: 1, open: 1 },
      ],
    });
    fake.openView();
    await settle(30);
    // Accepting the subagent's one hunk reviews it.
    const diff = await fake.call<{ hunks: { key: string }[] }>(CALLS.diff, { path: "src/b.rs", staged: false });
    await fake.call(CALLS.mark, { path: "src/b.rs", staged: false, keys: diff.hunks.map((one) => one.key), mark: "accepted" });
    await settle(30);
    state = await fake.serve<ReviewState>("review.state");
    expect(state.open).toBe(true);
    expect(state.sessions.find((one) => one.key === "c1#t1")?.open).toBe(0);
    expect(fake.notified.some((one) => one.event === "review")).toBe(true);
  });

  it("opens the review on one source, showing its first file, and on every file again", async () => {
    await start();
    await fake.serve("review.open", { session: "c1#t1" });
    let snap = await fake.call<Snapshot>(CALLS.snapshot);
    expect(snap.filter).toBe("c1#t1");
    expect(snap.shown).toEqual({ kind: "file", path: "src/b.rs", staged: false });
    expect(fake.opened).toContain("review");
    expect(fake.executed).toContainEqual({ id: "lume.panel.show", args: { panel: "addons.git-review.changes" } });
    await fake.serve("review.open", { session: null });
    snap = await fake.call<Snapshot>(CALLS.snapshot);
    expect(snap.filter).toBeNull();
  });

  it("filters from a view, and refuses what is no key", async () => {
    await start();
    const snap = await fake.call<Snapshot>(CALLS.setFilter, { key: "c1" });
    expect(snap.filter).toBe("c1");
    expect(snap.shown).toEqual({ kind: "file", path: "src/a.rs", staged: false });
    await expect(fake.call(CALLS.setFilter, { key: 3 })).rejects.toMatchObject({ code: "invalid_args" });
    await expect(fake.serve("review.open", { session: 3 })).rejects.toMatchObject({ code: "invalid_args" });
  });
});
