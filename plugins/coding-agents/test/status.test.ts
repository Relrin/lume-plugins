// How an agent session stands, from what its conversation or its terminal said.
import { describe, expect, it } from "vitest";

import {
  chatState,
  LastWork,
  replyOf,
  Since,
  subsOf,
  terminalState,
  TitleWork,
  titleWork,
  touchedOf,
} from "../src/host/status.ts";
import type { Block } from "../src/shared.ts";

type Tool = Extract<Block, { t: "tool" }>;

function tool(id: string, more: Partial<Tool> = {}): Tool {
  return { id, t: "tool", title: id, kind: "other", status: "ok", locations: [], parts: [], ...more };
}

describe("a conversation", () => {
  it("is idle before its agent runs, and works or waits in a turn", () => {
    expect(chatState("choose", 0, false)).toBe("idle");
    expect(chatState("starting", 0, true)).toBe("idle");
    expect(chatState("working", 0, true)).toBe("work");
    expect(chatState("working", 1, true)).toBe("wait");
  });

  it("is done after a turn, looked at or not, until its next turn", () => {
    expect(chatState("ready", 0, false)).toBe("idle");
    expect(chatState("ready", 0, true)).toBe("done");
    expect(chatState("working", 0, true)).toBe("work");
  });

  it("is idle once its program ended, whatever it did before", () => {
    expect(chatState("stopped", 0, true)).toBe("idle");
  });
});

describe("an agent in a terminal", () => {
  it("stands as its program says, with the time it says", () => {
    expect(terminalState({ state: "working", since: 10 }, undefined, undefined)).toEqual({ state: "work", since: 10 });
    expect(terminalState({ state: "blocked", since: 20 }, undefined, 30)).toEqual({ state: "wait", since: 20 });
    expect(terminalState({ state: "done", since: 40 }, undefined, undefined)).toEqual({ state: "done", since: 40 });
    expect(terminalState({ state: "idle", since: 40 }, undefined, undefined)).toEqual({ state: "idle" });
    expect(terminalState(undefined, undefined, undefined)).toEqual({ state: "idle" });
  });

  it("is done when its program is, looked at or not, until it works again", () => {
    expect(terminalState({ state: "done", since: 40 }, undefined, 50)).toEqual({ state: "done", since: 40 });
    expect(terminalState({ state: "working", since: 60 }, undefined, 50)).toEqual({ state: "work", since: 60 });
  });

  it("wants the user after a failure not looked at since, then is idle", () => {
    expect(terminalState({ state: "error", since: 40 }, undefined, 30)).toEqual({ state: "wait", since: 40 });
    expect(terminalState({ state: "error", since: 40 }, undefined, 50)).toEqual({ state: "idle" });
  });

  it("waits after a bell the user has not looked at since", () => {
    expect(terminalState(undefined, 70, undefined)).toEqual({ state: "wait", since: 70 });
    expect(terminalState(undefined, 70, 80)).toEqual({ state: "idle" });
    // A program that says it works again is working, bell or not.
    expect(terminalState({ state: "working", since: 90 }, 70, undefined)).toEqual({ state: "work", since: 90 });
  });
});

describe("subagents and the files changed", () => {
  const blocks: Block[] = [
    tool("t:a", { title: "Audit billing tests", sub: { at: 100 }, status: "run" }),
    tool("t:b", { title: "Update API schema", sub: { at: 200 }, status: "ok", ms: 50 }),
    tool("t:1", { kind: "edit", parent: "t:a", locations: [{ path: "tests/invoice.rs" }] }),
    tool("t:2", { kind: "read", parent: "t:a", locations: [{ path: "src/read-only.rs" }] }),
    tool("t:3", { kind: "edit", parent: "t:b", locations: [{ path: "api/openapi.yaml" }] }),
    tool("t:4", { kind: "delete", locations: [{ path: "src/legacy/round.rs" }] }),
    tool("t:5", { kind: "edit", locations: [{ path: "tests/invoice.rs", line: 3 }] }),
  ];

  it("lists each subagent with its state, since when, and what ran under it", () => {
    expect(subsOf(blocks)).toEqual([
      { key: "t:a", title: "Audit billing tests", state: "work", since: 100, touched: ["tests/invoice.rs"] },
      { key: "t:b", title: "Update API schema", state: "done", since: 250, touched: ["api/openapi.yaml"] },
    ]);
  });

  it("lists every file a tool changed once, and none it only read", () => {
    expect(touchedOf(blocks)).toEqual(["tests/invoice.rs", "api/openapi.yaml", "src/legacy/round.rs"]);
  });
});

describe("since when", () => {
  it("keeps the time a state began until the state changes, or takes the one given", () => {
    const since = new Since();
    expect(since.of("a", "work", 10)).toBe(10);
    expect(since.of("a", "work", 20)).toBe(10);
    expect(since.of("a", "idle", 30)).toBe(30);
    expect(since.of("a", "done", 40, 35)).toBe(35);
    since.keep([]);
    expect(since.of("a", "done", 50)).toBe(50);
  });
});

describe("what a chat changed", () => {
  it("is still told once its conversation is let go, until the chat is no longer listed", () => {
    const work = new LastWork();
    const blocks: Block[] = [
      tool("t1", { kind: "think", rawInput: { subagent_type: "general-purpose" }, sub: { at: 5 } } as Partial<Tool>),
      tool("e1", { kind: "edit", locations: [{ path: "tests/a.rs" }], parent: "t1" } as Partial<Tool>),
    ];
    const live = work.of("c1", blocks);
    expect(live.touched).toEqual(["tests/a.rs"]);
    expect(live.subs.map((one) => one.touched)).toEqual([["tests/a.rs"]]);
    expect(work.of("c1", null)).toEqual(live);
    work.keep(["c2"]);
    expect(work.of("c1", null)).toEqual({ subs: [], touched: [], turned: false });
  });

  it("says whether it had a turn, still once its conversation is let go", () => {
    const work = new LastWork();
    expect(work.of("c1", [tool("t1")]).turned).toBe(false);
    expect(work.of("c1", [{ id: "u1", t: "user", text: "fix it" }, tool("t1")]).turned).toBe(true);
    expect(work.of("c1", null).turned).toBe(true);
    expect(work.of("c2", null).turned).toBe(false);
  });
});

describe("what the agent said last", () => {
  it("is the text of the latest turn, kept once the conversation is let go", () => {
    const blocks: Block[] = [
      { id: "u1", t: "user", text: "first" },
      { id: "x1", t: "text", md: "old answer" },
      { id: "u2", t: "user", text: "review" },
      { id: "x2", t: "text", md: "Looking." },
      tool("r1", { kind: "read" }),
      { id: "x3", t: "text", md: "Findings follow." },
    ];
    const said = ["Looking.", "Findings follow."].join("\n\n");
    expect(replyOf(blocks)).toBe(said);
    const work = new LastWork();
    expect(work.reply("c1", blocks)).toBe(said);
    expect(work.reply("c1", null)).toBe(said);
  });
});

describe("Claude Code's terminal title", () => {
  it("says it works while its mark turns, and waits under its star", () => {
    expect(titleWork("claude", "\u25D0 Fix the build")).toBe("working");
    expect(titleWork("claude", "\u25D1 Fix the build")).toBe("working");
    expect(titleWork("claude", "\u2810 Fix the build")).toBe("working");
    expect(titleWork("claude", "> Fix the build")).toBe("working");
    expect(titleWork("claude", "\u2733 Fix the build")).toBe("idle");
    expect(titleWork("claude", "* Fix the build")).toBe("idle");
  });

  it("says nothing without a mark, or for another agent", () => {
    expect(titleWork("claude", "Claude Code")).toBeUndefined();
    expect(titleWork("claude", undefined)).toBeUndefined();
    expect(titleWork("codex", "\u25D0 Fix the build")).toBeUndefined();
  });

  it("is working since it began to turn, and done from when it stopped", () => {
    const titles = new TitleWork();
    expect(titles.read("s", "idle", 0)).toEqual({ state: "idle", since: 0 });
    expect(titles.read("s", "working", 10)).toEqual({ state: "working", since: 10 });
    // The mark turns every second: the work began when it first did.
    expect(titles.read("s", "working", 20)).toEqual({ state: "working", since: 10 });
    expect(titles.read("s", "idle", 30)).toEqual({ state: "done", since: 30 });
    expect(terminalState(titles.read("s", "idle", 40), undefined, 25)).toEqual({ state: "done", since: 30 });
    // Claude Code finished while the user watched it: still done, ready for the next message.
    expect(terminalState(titles.read("s", "idle", 40), undefined, 35)).toEqual({ state: "done", since: 30 });
    expect(titles.read("s", undefined, 50)).toBeUndefined();
  });

  it("forgets the sessions no longer listed", () => {
    const titles = new TitleWork();
    titles.read("s", "working", 0);
    titles.read("s", "idle", 5);
    titles.keep([]);
    expect(titles.read("s", "idle", 9)).toEqual({ state: "idle", since: 9 });
  });
});
