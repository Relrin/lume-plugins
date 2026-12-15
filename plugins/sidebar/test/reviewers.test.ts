// Reviewer agents in the sidebar: their chats are not listed as agents of their own, and
// each shows under what it reviews, working or with its findings.
import { beforeAll, describe, expect, it } from "vitest";

import { type AgentIn, build, type HostIn, type ReviewerIn, type Told } from "../src/model.ts";
import { CALLS, DEFAULT_SETTINGS, EVENTS, type Snapshot } from "../src/shared.ts";
import { agentRows, EMPTY_UI, heightOf, type Row, splitBottomRows, workspaceRows } from "../src/view/rows.ts";
import { type FakeLume, installLume, settle } from "./support/lume.ts";

const local: HostIn = { id: "local", kind: "local", label: "This PC", state: "connected" };

const chat = (key: string, pane: string, more: Partial<AgentIn> = {}): AgentIn => ({
  key,
  pane,
  kind: "chat",
  agent: "claude",
  label: "Claude Code",
  title: key,
  state: "done",
  since: 1,
  subs: [{ key: "t1", title: "Audit tests", state: "done", since: 1 }],
  ...more,
});

const reviewer = (id: string, pane: string, source: string | null, more: Partial<ReviewerIn> = {}): ReviewerIn => ({
  id,
  pane,
  agent: "codex",
  label: "Codex",
  title: `Review: ${id}`,
  source,
  state: "work",
  findings: 0,
  ...more,
});

function told(reviewers: ReviewerIn[]): Told {
  return {
    hosts: [local],
    workspaces: [{ name: "acme", open: true, holds: true, current: true }],
    sessions: [],
    focus: null,
    panes: ["p1", "r1", "r2", "r3"].map((pane) => ({ pane, workspace: "acme" })),
    agents: [chat("c1", "p1"), chat("rc1", "r1", { agent: "codex", label: "Codex" }), chat("rc2", "r2"), chat("rc3", "r3")],
    git: null,
    reviewers,
  };
}

const asked = [
  reviewer("v1", "r1", "c1"),
  reviewer("v2", "r2", "c1#t1", { state: "done", findings: 3, first: "src/a.rs" }),
  reviewer("v3", "r3", null, { state: "failed" }),
];

function snapshot(layout: "tabs" | "split" = "tabs"): Snapshot {
  return {
    revision: 1,
    hosts: build(told(asked)),
    focus: null,
    pinned: [],
    colours: {},
    settings: { ...DEFAULT_SETTINGS, detail: "detailed", layout },
    agents: "on",
    git: "on",
    review: null,
  };
}

function shape(rows: Row[]): string[] {
  return rows.flatMap((row) =>
    row.type === "item"
      ? [`${"  ".repeat(row.depth)}item ${row.item.key}`]
      : row.type === "sub"
        ? [`${"  ".repeat(row.depth)}sub ${row.sub.key}`]
        : row.type === "reviewer"
          ? [`${"  ".repeat(row.depth)}reviewer ${row.reviewer.key} ${row.reviewer.state} ${row.reviewer.findings}`]
          : [],
  );
}

describe("reviewers in the sidebar", () => {
  it("are no agents of their own, and go under the session they review, a subagent's under its session", () => {
    const [pc] = build(told(asked));
    const acme = pc!.spaces[0]!;
    expect(acme.items.map((item) => item.key)).toEqual(["c1"]);
    expect(acme.items[0]!.reviewers?.map((one) => [one.key, one.tile, one.kindLabel])).toEqual([
      ["v1", "codex", "Codex"],
      ["v2", "codex", "Codex"],
    ]);
    expect(acme.reviewers?.map((one) => one.key)).toEqual(["v3"]);
  });

  it("are rows under what they review, in the Workspaces and Agents tabs", () => {
    const ui = { ...EMPTY_UI, expanded: { c1: true } };
    expect(shape(workspaceRows(snapshot(), ui))).toEqual([
      "  item c1",
      "  reviewer v1 work 0",
      "  reviewer v2 done 3",
      "    sub t1",
      "  reviewer v3 failed 0",
    ]);
    expect(shape(agentRows(snapshot(), EMPTY_UI))).toContain("reviewer v2 done 3");
  });

  it("are not drawn in the split layout's list, which the review leaves alone", () => {
    const rows = splitBottomRows(snapshot("split"), { ...EMPTY_UI, picked: "local:acme" });
    expect(rows.some((row) => row.type === "reviewer")).toBe(false);
  });

  it("are rows of their own height", () => {
    const row = workspaceRows(snapshot(), EMPTY_UI).find((one) => one.type === "reviewer")!;
    expect(heightOf(row, "compact")).toBe(30);
  });
});

describe("the sidebar's code and the reviewers", () => {
  let fake: FakeLume;

  beforeAll(async () => {
    fake = installLume();
    fake.workspaces = [{ name: "acme", open: true, holds: true, current: true, root: "/code/acme" } as never];
    fake.panes = [{ pane: "p1", workspace: "acme" }, { pane: "r1", workspace: "acme" }];
    fake.agents = [chat("c1", "p1"), chat("rc1", "r1")];
    fake.git = { status: () => [], pull: () => [], review: () => ({ open: false, filter: null, sessions: [] }) };
    const listed = [reviewer("v1", "r1", "c1", { state: "done", findings: 2, first: "src/a.rs" })];
    const call = (globalThis as unknown as { lume: { services: { call: (p: string, n: string, a?: unknown) => Promise<unknown> } } }).lume
      .services;
    const before = call.call;
    call.call = async (plugin, name, args) =>
      plugin === "addons.git-review" && name === "reviewers" ? structuredClone(listed) : before(plugin, name, args);
    await import("../src/host.ts");
    await settle(5);
    fake.openView();
    await settle(40);
  });

  it("reads the reviewers and puts them under their session", () => {
    const last = fake.posts.filter((post) => post.event === EVENTS.snapshot).at(-1)!.payload as Snapshot;
    const acme = last.hosts[0]!.spaces[0]!;
    expect(acme.items.map((item) => item.key)).toEqual(["c1"]);
    expect(acme.items[0]!.reviewers?.[0]).toMatchObject({ key: "v1", findings: 2, first: "src/a.rs" });
  });

  it("opens a finding's file in the review", async () => {
    await fake.call(CALLS.openFinding, { path: "src/a.rs" });
    expect(fake.gitCalled.filter((one) => one.name === "review.open").at(-1)?.args).toEqual({ session: null, path: "src/a.rs" });
  });
});
