// The review by session on the sidebar's rows: ready for review, reviewed, and the one
// the review is filtered to; decorated in the Tabs layout only, as nested or Agents rows.
import { beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, type Host, type Item, type ItemState, type Review, type Snapshot } from "../src/shared.ts";
import { agentRows, EMPTY_UI, type Row, splitBottomRows, workspaceRows } from "../src/view/rows.ts";
import { CALLS, EVENTS } from "../src/shared.ts";
import { type FakeLume, installLume, settle } from "./support/lume.ts";

function agent(key: string, state: ItemState, more: Partial<Item> = {}): Item {
  return { key, type: "agent", title: key, pane: `pane-${key}`, state, since: 1, tile: "claude", kindLabel: "Claude Code", subs: [], ...more };
}

const items = [
  agent("a1", "wait", { subs: [{ key: "t1", title: "Audit tests", state: "done", since: 1 }] }),
  agent("a6", "done"),
  agent("a8", "idle"),
  agent("a2", "work"),
];
const host: Host = {
  id: "local",
  kind: "local",
  label: "This PC",
  meta: "local",
  adds: true,
  spaces: [{ key: "local:acme", name: "acme", letter: "A", tint: 0, open: true, current: true, items }],
};

function snapshot(review: Review | null, layout: "tabs" | "split" = "tabs"): Snapshot {
  return {
    revision: 1,
    hosts: [host],
    focus: null,
    pinned: ["a6"],
    settings: { ...DEFAULT_SETTINGS, detail: "detailed", layout },
    agents: "on",
    git: "on",
    review,
  };
}

const review: Review = {
  open: true,
  filter: "a1#t1",
  sessions: {
    a1: { files: 2, open: 2 },
    "a1#t1": { files: 1, open: 1 },
    a6: { files: 1, open: 1 },
    a8: { files: 3, open: 0 },
    a2: { files: 1, open: 1 },
  },
};

function marks(rows: Row[]): string[] {
  return rows.flatMap((row) => {
    if (row.type !== "item" && row.type !== "sub") return [];
    const name = row.type === "item" ? row.key : `sub ${row.sub.key}`;
    const r = row.review;
    return [`${name}${r === undefined ? "" : ` ${r.mark ?? "-"}${r.picked ? " picked" : ""}`}`];
  });
}

describe("rows in the review", () => {
  it("say ready or reviewed once the session finished, and mark the one the review is filtered to", () => {
    const ui = { ...EMPTY_UI, expanded: { a1: true } };
    expect(marks(workspaceRows(snapshot(review), ui))).toEqual([
      // The Pinned section is at the top level: not decorated there.
      "pinned:a6",
      "item:local:acme:a1 -",
      "sub t1 ready picked",
      "item:local:acme:a6 ready",
      "item:local:acme:a8 reviewed",
      "item:local:acme:a2 -",
    ]);
  });

  it("are decorated in the Agents tab, pinned ones too", () => {
    expect(marks(agentRows(snapshot(review), EMPTY_UI))).toContain("pinned:a6 ready");
    expect(marks(agentRows(snapshot(review), EMPTY_UI))).toContain("st-idle:a8 reviewed");
  });

  it("are not decorated in the split layout, nor without the review by session", () => {
    const space = { ...EMPTY_UI, picked: "local:acme" };
    expect(marks(splitBottomRows(snapshot(review, "split"), space)).every((one) => !one.includes(" "))).toBe(true);
    expect(marks(workspaceRows(snapshot(null), EMPTY_UI)).every((one) => !one.includes(" "))).toBe(true);
  });

  it("say no one is picked while the review is closed", () => {
    const closed = { ...review, open: false };
    const ui = { ...EMPTY_UI, expanded: { a1: true } };
    expect(marks(workspaceRows(snapshot(closed), ui))).toContain("sub t1 ready");
  });
});

describe("the sidebar's code and the review", () => {
  let fake: FakeLume;
  let state: unknown = null;

  beforeAll(async () => {
    fake = installLume();
    fake.workspaces = [{ name: "acme", open: true, holds: true, current: true, root: "/code/acme" } as never];
    fake.git = { status: () => [], pull: () => [], review: () => state };
    state = { open: true, filter: null, sessions: [{ key: "c1", root: "/code/acme", files: 2, open: 1 }, { key: "c1", root: "/code/other", files: 1, open: 1 }] };
    await import("../src/host.ts");
    await settle(5);
    fake.openView();
    await settle(40);
  });

  function last(): Snapshot {
    return fake.posts.filter((post) => post.event === EVENTS.snapshot).at(-1)!.payload as Snapshot;
  }

  it("reads how the review stands, summing a session's repositories", () => {
    expect(last().review).toEqual({ open: true, filter: null, sessions: { c1: { files: 3, open: 2 } } });
  });

  it("reads it again when Git review says it changed", async () => {
    state = { open: false, filter: null, sessions: [] };
    for (const listener of [() => fake.tell("git" as never, null)]) listener();
    await settle(40);
    // The status event and the review event both read everything again.
    expect(last().review).toEqual({ open: false, filter: null, sessions: {} });
  });

  it("opens the review on a session, or on every file", async () => {
    await fake.call(CALLS.reviewSession, { key: "c1" });
    await fake.call(CALLS.reviewSession, { key: null });
    const opened = fake.gitCalled.filter((call) => call.name === "review.open").map((call) => call.args);
    expect(opened).toEqual([{ session: "c1" }, { session: null }]);
    await expect(fake.call(CALLS.reviewSession, { key: 4 })).rejects.toMatchObject({ code: "invalid" });
  });

  it("asks Git review to let git run on a machine, as the lock's press says", async () => {
    await fake.call(CALLS.unblockGit, { machine: "wsl:Ubuntu", fix: "allow" });
    expect(fake.gitCalled.filter((call) => call.name === "machine.unblock").map((call) => call.args)).toEqual([
      { machine: "wsl:Ubuntu", how: "allow" },
    ]);
    await expect(fake.call(CALLS.unblockGit, { machine: "wsl:Ubuntu", fix: "open" })).rejects.toMatchObject({ code: "invalid" });
  });
});
