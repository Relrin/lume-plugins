// Which pane has each session, two panes on one session, a conversation that takes what
// changed from the agent giving it again, Claude Code's files of its programs, and the
// id a new terminal session is begun under. None of it runs a program.
import { describe, expect, it } from "vitest";

import { BUILT_IN } from "../src/host/catalogue.ts";
import { parseRecord, recordPath } from "../src/host/claude-registry.ts";
import { applyOp, Conversation } from "../src/host/conversation.ts";
import { type ChatHold, holdersOf, type TerminalHold, twiceOpen } from "../src/host/holders.ts";
import { freshSession, terminalLaunch } from "../src/host/launch.ts";
import type { AgentDef, Block, Op } from "../src/shared.ts";

const chat = (id: string, session: string, more: Partial<ChatHold> = {}): ChatHold => ({
  chat: id,
  agent: "claude",
  session,
  panes: [`pane-${id}`],
  follows: false,
  ...more,
});

const terminal = (pane: string, session: string, more: Partial<TerminalHold> = {}): TerminalHold => ({
  pane,
  agent: "claude",
  session,
  ...more,
});

describe("which pane has a session", () => {
  it("is the chat whose agent has it open, with the pane that shows it", () => {
    const held = holdersOf("claude", [chat("c1", "s1", { title: "Fix it" })], []);
    expect(held.get("s1")).toEqual({ kind: "chat", chat: "c1", pane: "pane-c1", title: "Fix it" });
  });

  it("is never the chat that asks, one that only follows, or one of another agent", () => {
    const held = holdersOf(
      "claude",
      [chat("me", "s1"), chat("follower", "s2", { follows: true }), chat("other", "s3", { agent: "pi" })],
      [],
      "me",
    );
    expect([...held.keys()]).toEqual([]);
  });

  it("is a terminal before a chat: the chat is then the second copy", () => {
    const held = holdersOf("claude", [chat("c1", "s1")], [terminal("t1", "s1", { title: "Claude Code" })]);
    expect(held.get("s1")).toEqual({ kind: "terminal", pane: "t1", title: "Claude Code" });
  });

  it("is the first of two terminals", () => {
    const held = holdersOf("claude", [], [terminal("t1", "s1"), terminal("t2", "s1")]);
    expect(held.get("s1")).toMatchObject({ pane: "t1" });
  });
});

describe("two panes on one session", () => {
  it("are told by the one that came to it later", () => {
    const came = new Map([
      ["t1", 100],
      ["t2", 200],
    ]);
    const twice = twiceOpen([], [terminal("t1", "s1"), terminal("t2", "s1")], (pane) => came.get(pane) ?? 0);
    expect(twice).toEqual([{ agent: "claude", session: "s1", pane: "t2", other: "t1", otherKind: "terminal" }]);
  });

  it("are told once where both came at the same time", () => {
    const twice = twiceOpen([], [terminal("t2", "s1"), terminal("t1", "s1")], () => 0);
    expect(twice.map((one) => one.pane)).toEqual(["t2"]);
  });

  it("include a terminal on a session that a chat has, and not one that a chat follows", () => {
    expect(twiceOpen([chat("c1", "s1")], [terminal("t1", "s1")], () => 0)).toEqual([
      { agent: "claude", session: "s1", pane: "t1", other: "pane-c1", otherKind: "chat" },
    ]);
    expect(twiceOpen([chat("c1", "s1", { follows: true })], [terminal("t1", "s1")], () => 0)).toEqual([]);
    expect(twiceOpen([], [terminal("t1", "s1"), terminal("t2", "s2")], () => 0)).toEqual([]);
  });
});

/** A conversation given again: what the agent says when it loads a session, in order. */
function given(turns: readonly { user: string; tool?: "run" | "ok"; agent?: string }[], now = 1000): Block[] {
  const conv = new Conversation();
  for (const [index, turn] of turns.entries()) {
    conv.apply({ sessionUpdate: "user_message_chunk", content: { type: "text", text: turn.user } }, now);
    if (turn.tool) {
      conv.apply({ sessionUpdate: "tool_call", toolCallId: `call${index}`, title: "Read a file", kind: "read", status: "in_progress" }, now);
      if (turn.tool === "ok") {
        conv.apply({ sessionUpdate: "tool_call_update", toolCallId: `call${index}`, status: "completed" }, now + 5);
      }
    }
    if (turn.agent) conv.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: turn.agent } }, now);
  }
  conv.finishWriting(now);
  return conv.blocks;
}

describe("a conversation that takes the blocks of the agent giving it again", () => {
  /** The ops it sent, and a view's copy kept up with them alone. */
  const follow = (conv: Conversation, view: readonly Block[]): { ops: Op[]; view: readonly Block[] } => {
    const ops = conv.drain();
    let seen = view;
    for (const op of ops) seen = applyOp(seen, op);
    return { ops, view: seen };
  };

  it("shows them, and sends nothing when they are as they were", () => {
    const conv = new Conversation();
    expect(conv.adopt(given([{ user: "hello", agent: "hi" }]), 1000)).toBe(true);
    const first = follow(conv, []);
    expect(first.view.map((block) => block.t)).toEqual(["user", "text"]);
    expect(conv.adopt(given([{ user: "hello", agent: "hi" }], 9000), 9000)).toBe(false);
    expect(follow(conv, first.view).ops).toEqual([]);
  });

  it("sends only what was added", () => {
    const conv = new Conversation();
    conv.adopt(given([{ user: "hello", agent: "hi" }]), 1000);
    const first = follow(conv, []);
    expect(conv.adopt(given([{ user: "hello", agent: "hi" }, { user: "more", agent: "sure" }]), 2000)).toBe(true);
    const second = follow(conv, first.view);
    expect(second.ops.map((op) => (op.o === "block" ? op.block.id : op.o))).toEqual(["b3", "b4"]);
    expect(second.view).toEqual(conv.blocks);
  });

  it("shows a tool that still runs, and how long it took once it is done", () => {
    const conv = new Conversation();
    conv.adopt(given([{ user: "look", tool: "run" }]), 1000);
    const tool = () => conv.blocks.find((block) => block.t === "tool");
    expect(tool()).toMatchObject({ status: "run" });
    expect(tool()).not.toHaveProperty("ms");
    conv.drain();
    conv.adopt(given([{ user: "look", tool: "ok" }]), 4000);
    expect(tool()).toMatchObject({ status: "ok", ms: 3000 });
    expect(conv.drain()).toHaveLength(1);
  });

  it("does not say how long a tool took that was done before it was first seen", () => {
    const conv = new Conversation();
    conv.adopt(given([{ user: "look", tool: "ok" }]), 1000);
    expect(conv.blocks.find((block) => block.t === "tool")).not.toHaveProperty("ms");
  });

  it("is shown again whole where the agent shortened the conversation", () => {
    const conv = new Conversation();
    conv.adopt(given([{ user: "one", agent: "a" }, { user: "two", agent: "b" }]), 1000);
    const first = follow(conv, []);
    const shorter = given([{ user: "summary of what was said", agent: "c" }]);
    // The same numbers, other blocks: the first block is not the one that was shown.
    const renumbered = shorter.map((block, index) => ({ ...block, id: `x${index}` }));
    conv.adopt(renumbered, 2000);
    const second = follow(conv, first.view);
    expect(second.ops[0]).toEqual({ o: "reset" });
    expect(second.view).toEqual(conv.blocks);
    expect(conv.blocks.map((block) => block.id)).toEqual(["x0", "x1"]);
  });

  it("says how long nothing took while the agent gives the conversation again from its start", () => {
    const conv = new Conversation();
    conv.givenAgain = true;
    conv.apply({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Hmm." } }, 1000);
    conv.apply({ sessionUpdate: "tool_call", toolCallId: "c1", title: "Read a file", kind: "read", status: "in_progress" }, 1000);
    conv.apply({ sessionUpdate: "tool_call_update", toolCallId: "c1", status: "completed" }, 1001);
    conv.endTurn(1002, false);
    conv.givenAgain = false;
    expect(conv.blocks.find((block) => block.t === "think")).not.toHaveProperty("ms");
    expect(conv.blocks.find((block) => block.t === "tool")).not.toHaveProperty("ms");
    // What comes after is counted again.
    conv.apply({ sessionUpdate: "tool_call", toolCallId: "c2", title: "Read a file", kind: "read", status: "in_progress" }, 2000);
    conv.apply({ sessionUpdate: "tool_call_update", toolCallId: "c2", status: "completed" }, 2500);
    expect(conv.blocks.filter((block) => block.t === "tool")[1]).toMatchObject({ ms: 500 });
  });

  it("numbers what it adds itself after what it took", () => {
    const conv = new Conversation();
    conv.adopt(given([{ user: "one", agent: "a" }]), 1000);
    conv.note("Something to know.");
    expect(conv.blocks.map((block) => block.id)).toEqual(["b1", "b2", "b3"]);
  });
});

describe("the file Claude Code keeps of a program of it", () => {
  it("is read by its process number", () => {
    expect(recordPath(4711)).toBe("${home}/.claude/sessions/4711.json");
    expect(parseRecord(JSON.stringify({ pid: 4711, sessionId: "0b5c-11", cwd: "D:\\code", kind: "interactive" }), 4711)).toEqual({
      pid: 4711,
      sessionId: "0b5c-11",
      cwd: "D:\\code",
      kind: "interactive",
    });
  });

  it("says nothing where it is of another process, has no session, or is no such file", () => {
    expect(parseRecord(JSON.stringify({ pid: 1, sessionId: "s" }), 4711)).toBeNull();
    expect(parseRecord(JSON.stringify({ pid: 4711 }), 4711)).toBeNull();
    expect(parseRecord(JSON.stringify({ pid: 4711, sessionId: "../../etc" }), 4711)).toBeNull();
    expect(parseRecord("not json", 4711)).toBeNull();
    expect(parseRecord("[1]", 4711)).toBeNull();
  });
});

describe("the id a new terminal session is begun under", () => {
  const claude = BUILT_IN.find((one) => one.id === "claude") as AgentDef;
  const pi = BUILT_IN.find((one) => one.id === "pi") as AgentDef;
  const codex = BUILT_IN.find((one) => one.id === "codex") as AgentDef;

  it("is a random UUID, for the agents that take one", () => {
    const one = freshSession(pi);
    expect(one).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(freshSession(pi)).not.toBe(one);
    expect(freshSession(codex)).toBeUndefined();
  });

  it("is never given to Claude Code, which would refuse it when the terminal is started again", () => {
    expect(freshSession(claude)).toBeUndefined();
    expect(terminalLaunch(claude, null, undefined, false, "1234-abcd").args).toEqual([]);
  });

  it("is none where the user's own arguments already say which session it opens", () => {
    expect(freshSession({ ...pi, tui: { program: "pi", args: ["--session=abc"] } })).toBeUndefined();
    expect(freshSession({ ...pi, tui: { program: "pi", args: ["--continue"] } })).toBeUndefined();
  });

  it("is given to a new session, and never with one that goes on", () => {
    expect(terminalLaunch(pi, null, undefined, false, "1234-abcd").args).toEqual(["--session-id", "1234-abcd"]);
    expect(terminalLaunch(pi, null, "old", false, "1234-abcd").args).toEqual(["--session", "old"]);
    expect(terminalLaunch(codex, null, undefined, false, "1234-abcd").args).toEqual([]);
    expect(terminalLaunch(pi, null, undefined, false, "not an id!").args).toEqual([]);
  });
});
