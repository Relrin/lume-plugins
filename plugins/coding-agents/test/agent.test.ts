// The protocol client and the conversation model against a program that speaks the
// protocol: the stand-in agent, run as a real program with its output cut into pieces
// at awkward places.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { AcpClient, type PermissionRequest } from "../src/host/acp.ts";
import { Lines, Utf8Decoder } from "../src/host/bytes.ts";
import { applyOp, Conversation } from "../src/host/conversation.ts";
import { CLOSED, RpcFailure } from "../src/host/rpc.ts";
import type { Block } from "../src/shared.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));

interface Link {
  child: ChildProcessWithoutNullStreams;
  client: AcpClient;
  conv: Conversation;
  /** A view's copy of the blocks, kept up with the ops alone. */
  seen: () => readonly Block[];
  asked: PermissionRequest[];
  answer: (option: string | null) => void;
}

const started: ChildProcessWithoutNullStreams[] = [];

function link(answerWith: string | null | "wait" = "yes"): Link {
  const child = spawn(process.execPath, [AGENT]);
  started.push(child);
  const conv = new Conversation();
  const asked: PermissionRequest[] = [];
  let pending: ((option: string | null) => void) | null = null;
  let seen: readonly Block[] = [];
  const client = new AcpClient((line) => child.stdin.write(`${line}\n`), {
    update: (_session, update) => {
      conv.apply(update, Date.now());
      for (const op of conv.drain()) seen = applyOp(seen, op);
    },
    permission: (request) =>
      new Promise((resolve) => {
        asked.push(request);
        const id = conv.permission(request, Date.now());
        const settle = (option: string | null) => {
          conv.resolve(id, option);
          resolve(option === null ? { outcome: "cancelled" } : { outcome: "selected", optionId: option });
        };
        if (answerWith === "wait") pending = settle;
        else settle(answerWith);
      }),
  });
  const decoder = new Utf8Decoder();
  const lines = new Lines();
  child.stdout.on("data", (chunk: Buffer) => {
    // Three bytes at a time, so that lines and characters arrive in pieces.
    for (let at = 0; at < chunk.length; at += 3) {
      for (const line of lines.push(decoder.decode(chunk.subarray(at, at + 3)))) client.feed(line);
    }
  });
  child.on("exit", () => client.close("the program of the agent ended"));
  return {
    child,
    client,
    conv,
    seen: () => {
      for (const op of conv.drain()) seen = applyOp(seen, op);
      return seen;
    },
    asked,
    answer: (option) => pending?.(option),
  };
}

afterEach(() => {
  for (const child of started.splice(0)) child.kill();
});

const cwd = mkdtempSync(join(tmpdir(), "lume-agents-test-"));

async function begin(l: Link): Promise<string> {
  const info = await l.client.initialize({ name: "test", title: "Test", version: "0" });
  expect(info.agentInfo?.title).toBe("Stand-in agent");
  const setup = await l.client.newSession(cwd);
  l.conv.setup(setup);
  return setup.sessionId as string;
}

describe("a conversation with an agent", () => {
  it("learns what the agent offers when a session opens", async () => {
    const l = link();
    await begin(l);
    expect(l.client.canLoad).toBe(true);
    expect(l.client.canList).toBe(true);
    expect(l.client.takesImages).toBe(true);
    expect(l.conv.offer.modes.map((mode) => mode.id)).toEqual(["ask", "edits", "plan"]);
    expect(l.conv.offer.mode).toBe("ask");
    expect(l.conv.offer.models.map((model) => model.name)).toEqual(["Stand-in Large", "Stand-in Small"]);
    expect(l.conv.offer.efforts.map((effort) => effort.id)).toEqual(["low", "medium", "high"]);
    // The model is one of the options the agent has of its own, the mode is not.
    expect(l.conv.sources).toEqual({ model: "model", effort: "effort" });
  });

  it("turns a whole turn into blocks, the same for the views as for itself", async () => {
    const l = link("yes");
    const session = await begin(l);
    l.conv.user("Fix the rounding", undefined, Date.now());
    const { reason, ...took } = await l.client.prompt(session, [{ type: "text", text: "Fix the rounding" }]);
    l.conv.took(took);
    l.conv.endTurn(Date.now(), false);
    expect(reason).toBe("end_turn");

    const blocks = l.conv.blocks;
    expect(blocks.map((block) => block.t)).toEqual(["user", "think", "plan", "tool", "tool", "perm", "tool", "text"]);
    expect(l.seen()).toEqual(blocks);

    const think = blocks[1];
    expect(think).toMatchObject({ t: "think" });
    expect(think?.t === "think" && think.streaming).toBeFalsy();
    expect(think?.t === "think" && think.text).toContain("QST 4.69");

    const plan = blocks[2];
    expect(plan?.t === "plan" && plan.entries.map((entry) => entry.status)).toEqual([
      "completed",
      "completed",
      "completed",
    ]);

    const read = blocks[3];
    expect(read).toMatchObject({ t: "tool", kind: "read", status: "ok", title: "Read src/billing/tax.rs" });
    expect(read?.t === "tool" && read.locations).toEqual([{ path: "src/billing/tax.rs", line: 104 }]);
    expect(read?.t === "tool" && typeof read.ms).toBe("number");

    const edit = blocks[4];
    expect(edit).toMatchObject({ t: "tool", kind: "edit", status: "ok" });
    const diff = edit?.t === "tool" ? edit.parts[0] : undefined;
    expect(diff).toMatchObject({ p: "diff", path: "src/billing/tax.rs" });
    expect(diff?.p === "diff" && diff.newText).toContain("Rounded once per invoice");

    const perm = blocks[5];
    expect(perm).toMatchObject({ t: "perm", chosen: "yes", kind: "edit" });
    expect(perm?.t === "perm" && perm.options.map((option) => option.kind)).toEqual([
      "allow_once",
      "allow_always",
      "reject_once",
    ]);
    expect(perm?.t === "perm" && perm.parts[0]?.p).toBe("diff");

    const run = blocks[6];
    expect(run).toMatchObject({ t: "tool", kind: "execute", status: "ok" });
    expect(run?.t === "tool" && run.input).toContain("cargo test");

    const text = blocks[7];
    expect(text?.t === "text" && text.streaming).toBeFalsy();
    const md = text?.t === "text" ? text.md : "";
    expect(md).toContain("```mermaid\ngraph LR");
    expect(md).toContain("```ipynb\n{");
    expect(md).toContain("Revenu Québec");
    expect(md.endsWith("which is what the receipt shows.")).toBe(true);

    expect(l.conv.offer.usage).toEqual({
      used: 61_400,
      size: 200_000,
      turn: { input: 2_400, cacheRead: 48_000, cacheWrite: 1_200, output: 900, total: 52_500 },
      spent: { input: 2_400, cacheRead: 48_000, cacheWrite: 1_200, output: 900, total: 52_500 },
      models: [
        { model: "stand-in-large", total: 52_500 },
        { model: "stand-in-small", total: 4_600 },
      ],
    });
    expect(l.conv.offer.title).toBe("Fix QST rounding drift");
    expect(l.conv.offer.commands.map((command) => command.name)).toEqual(["review", "test"]);
  });

  it("follows the agent when an answer changes its mode", async () => {
    const l = link("always");
    const session = await begin(l);
    await l.client.prompt(session, [{ type: "text", text: "go" }]);
    expect(l.conv.offer.mode).toBe("edits");
    // In that mode it no longer asks.
    await l.client.prompt(session, [{ type: "text", text: "again" }]);
    expect(l.asked).toHaveLength(1);
  }, 20_000);

  it("shows a refused change as failed", async () => {
    const l = link("no");
    const session = await begin(l);
    await l.client.prompt(session, [{ type: "text", text: "go" }]);
    l.conv.endTurn(Date.now(), false);
    const edit = l.conv.blocks.find((block) => block.id === "t:t2");
    expect(edit).toMatchObject({ t: "tool", status: "fail" });
    expect(l.conv.blocks.at(-1)).toMatchObject({ t: "text", md: "Left as it was. Tell me what to do instead." });
  });

  it("stops a turn that waits on a question, and closes the question", async () => {
    const l = link("wait");
    const session = await begin(l);
    const turn = l.client.prompt(session, [{ type: "text", text: "go" }]);
    while (l.asked.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(l.conv.open()).toHaveLength(1);
    l.answer(null);
    l.client.cancel(session);
    expect((await turn).reason).toBe("cancelled");
    l.conv.endTurn(Date.now(), true);
    expect(l.conv.open()).toHaveLength(0);
    expect(l.conv.blocks.find((block) => block.t === "perm")).toMatchObject({ cancelled: true });
    // What was still under way is shown as not done.
    expect(l.conv.blocks.find((block) => block.id === "t:t2")).toMatchObject({ status: "fail" });
  });

  it("sets the choices of the agent by whichever way the agent offers them", async () => {
    const l = link();
    const session = await begin(l);
    const options = await l.client.setConfig(session, "model", "small");
    l.conv.config(options ?? []);
    expect(l.conv.offer.model).toBe("small");
    await l.client.setMode(session, "plan");
    await expect(l.client.setModel(session, "small")).rejects.toMatchObject({ code: -32601 });
  });

  it("lists the conversations of a folder and gets one again from its start", async () => {
    const first = link();
    const session = await begin(first);
    await first.client.prompt(session, [{ type: "text", text: "a short one" }]);
    first.child.kill();

    const second = link();
    await second.client.initialize({ name: "test", title: "Test", version: "0" });
    const listed = await second.client.listSessions(cwd);
    expect(listed.sessions.map((one) => one.sessionId)).toContain(session);
    second.conv.setup(await second.client.loadSession(session, cwd));
    second.conv.endTurn(Date.now(), false);
    expect(second.conv.blocks.map((block) => block.t)).toEqual(["user", "text"]);
    expect(second.conv.blocks[0]).toMatchObject({ text: "a short one" });
    await expect(second.client.loadSession("no-such-session", cwd)).rejects.toBeInstanceOf(RpcFailure);
  });

  it("gives a session the user's title, which the agent lists it by", async () => {
    const first = link();
    const session = await begin(first);
    expect(first.client.canTitle).toBe(true);
    await first.client.prompt(session, [{ type: "text", text: "a short one" }]);
    await first.client.setTitle(session, "  Tax rounding  ");
    await expect(first.client.setTitle(session, " ")).rejects.toMatchObject({ code: -32602 });
    first.child.kill();

    const second = link();
    await second.client.initialize({ name: "test", title: "Test", version: "0" });
    const listed = await second.client.listSessions(cwd);
    expect(listed.sessions.find((one) => one.sessionId === session)?.title).toBe("Tax rounding");
  });

  it("fails what it was waiting for when the program of the agent ends", async () => {
    const l = link();
    const session = await begin(l);
    await expect(l.client.prompt(session, [{ type: "text", text: "fail now" }])).rejects.toMatchObject({
      code: CLOSED,
    });
    await expect(l.client.newSession(cwd)).rejects.toMatchObject({ code: CLOSED });
  });
});

describe("a conversation that was kept", () => {
  it("is read back with nothing left under way, and numbers on from where it was", () => {
    const conv = new Conversation([
      { id: "b1", t: "user", text: "hello" },
      { id: "b2", t: "text", md: "half an ans", streaming: true },
      { id: "t:9", t: "tool", title: "Run", kind: "execute", status: "run", locations: [], parts: [] },
      { id: "b3", t: "perm", title: "May I?", kind: "edit", parts: [], locations: [], options: [] },
    ]);
    expect(conv.blocks[1]).toEqual({ id: "b2", t: "text", md: "half an ans" });
    expect(conv.blocks[2]).toMatchObject({ status: "fail" });
    expect(conv.blocks[3]).toMatchObject({ cancelled: true });
    conv.user("next", undefined, 0);
    expect(conv.blocks.at(-1)?.id).toBe("b4");
  });

  it("joins the pieces of a text into one change for the views", () => {
    const conv = new Conversation();
    for (const piece of ["Hel", "lo, ", "world"]) {
      conv.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: piece } }, 0);
    }
    const ops = conv.drain();
    expect(ops).toEqual([
      { o: "block", block: { id: "b1", t: "text", md: "Hel", streaming: true } },
      { o: "append", id: "b1", text: "lo, world" },
    ]);
    expect(conv.blocks[0]).toMatchObject({ md: "Hello, world" });
  });

  it("shows a kept copy again in place of what an agent began to give", () => {
    const kept: Block[] = [
      { id: "b1", t: "user", text: "hello" },
      { id: "b2", t: "text", md: "an answer" },
    ];
    const conv = new Conversation(kept);
    conv.drain();
    // The agent starts to give the conversation again, and fails partway.
    conv.reset();
    conv.apply({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "hel" } }, 0);
    conv.restore(kept);
    let seen: readonly Block[] = kept;
    for (const op of conv.drain()) seen = applyOp(seen, op);
    expect(seen).toEqual(kept);
    expect(conv.blocks).toEqual(kept);
    // What comes next takes a name nothing had, the abandoned piece included.
    conv.note("and on", "info", 0);
    expect(conv.blocks.at(-1)?.id).toBe("b4");
  });

  it("passes over what it does not know", () => {
    const conv = new Conversation();
    conv.apply({ sessionUpdate: "something_new", payload: 1 }, 0);
    conv.apply({ sessionUpdate: "tool_call", toolCallId: "" } as never, 0);
    expect(conv.blocks).toEqual([]);
  });
});
