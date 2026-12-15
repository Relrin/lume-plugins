// A chat that follows a session a terminal has: it shows the session as the terminal
// goes on with it, takes no message of its own, and goes on with it once the terminal
// let go of it. The terminal here is the stand-in's store written to, as an agent's own
// program writes its session down; the chat's agent is the stand-in, run for real.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Chats } from "../src/host/chats.ts";
import type { TerminalHold } from "../src/host/holders.ts";
import { type ChatEvent, type Config, EMPTY_CONFIG, ERRORS } from "../src/shared.ts";
import { type FakeLume, installLume } from "./support/lume.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));

let fake: FakeLume;
let home: string;
let cwd: string;
let posted: ChatEvent[];
let terminals: TerminalHold[];
let open: Chats[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lume-stand-in-"));
  cwd = mkdtempSync(join(tmpdir(), "lume-agents-follow-"));
  fake = installLume({ "standin-acp": [process.execPath, AGENT] });
  posted = [];
  terminals = [];
  open = [];
  Object.assign((globalThis as unknown as { lume: Record<string, unknown> }).lume, {
    fs: {
      read: async () => {
        throw new Error("nothing was kept");
      },
      write: async () => {},
    },
    views: {
      post: async (_instance: string, _event: string, data: ChatEvent) => {
        posted.push(data);
      },
      instances: async () => [],
    },
  });
});

afterEach(() => {
  for (const one of open) one.shutdown();
  fake.cleanUp();
});

/** The terminal goes on with the session: what it said is written down, as now. */
function said(id: string, turns: readonly string[], at = new Date().toISOString()): void {
  writeFileSync(
    join(home, `${id}.json`),
    JSON.stringify({ cwd, turns: turns.map((user) => ({ user, agent: `Done: ${user}.` })), updatedAt: at }),
  );
}

function config(): Config {
  return {
    ...EMPTY_CONFIG,
    agents: Object.fromEntries(
      ["claude", "codex", "pi", "gemini", "opencode", "antigravity", "copilot", "cursor", "goose", "qwen"].map((id) => [id, { enabled: false }]),
    ),
    custom: [
      {
        id: "standin",
        label: "Standin",
        tui: { program: "standin", args: [] },
        acp: { program: "standin-acp", args: [] },
        resume: ["--resume", "{session}"],
        custom: true,
        env: { STAND_IN_HOME: home },
      },
    ],
  };
}

function chats(): Chats {
  const made = new Chats({
    config: async () => config(),
    workspace: async () => ({ key: "ws", name: "ws", root: cwd }),
    found: async () => ({ tui: true, acp: true }),
    prefs: async () => ({ diffLayout: "unified", autoWarned: false }),
    folder: async () => cwd,
    offered: () => {},
    terminals: async (agent) => terminals.filter((one) => one.agent === agent),
  });
  open.push(made);
  return made;
}

async function until(done: () => boolean, ms = 12_000): Promise<void> {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 25));
  if (!done()) throw new Error("it did not happen in time");
}

const userTexts = (all: Chats, instance: string) =>
  all
    .of(instance)
    .conv.blocks.flatMap((block) => (block.t === "user" ? [block.text] : []));

describe("a chat on a session that a terminal has", () => {
  it("follows it as the terminal goes on, and goes on with it once the terminal let go", async () => {
    said("s1", ["the first"], "2026-12-14T09:00:00.000Z");
    terminals = [{ pane: "t1", agent: "standin", session: "s1", title: "Standin", busy: true }];
    const all = chats();
    const snapshot = await all.open({ agent: "standin", cwd, session: "s1" }, "v1");
    const id = snapshot.chat;
    await until(() => all.of("v1").phase === "ready" && userTexts(all, "v1").includes("the first"));
    expect(all.followed("v1")).toBe("t1");
    expect(all.about(id)).toMatchObject({ ready: false });
    expect(() => all.sendTo(id, "hello")).toThrowError(expect.objectContaining({ code: ERRORS.inUse }));
    await expect(all.release("v1")).rejects.toMatchObject({ code: ERRORS.inUse });

    // The terminal goes on: the chat shows what was added, and nothing again.
    const before = posted.length;
    said("s1", ["the first", "the second"]);
    await until(() => userTexts(all, "v1").includes("the second"));
    const ops = posted.slice(before).flatMap((event) => event.ops);
    expect(ops.some((op) => op.o === "reset")).toBe(false);
    expect(ops.filter((op) => op.o === "block").map((op) => (op.o === "block" ? op.block.t : ""))).toEqual(["user", "text"]);
    expect(all.about(id)).toMatchObject({ busy: true });

    // While a terminal has it, going on with it here is refused, unless the terminal was ended for it.
    await expect(all.continueHere("v1")).rejects.toMatchObject({ code: ERRORS.inUse, data: { pane: "t1", kind: "terminal" } });

    // The terminal let go of it, after one more turn: that is read too.
    said("s1", ["the first", "the second", "the third"]);
    terminals = [];
    await until(() => all.of("v1").follow?.ended === true);
    await until(() => userTexts(all, "v1").includes("the third"));
    expect(all.followed("v1")).toBeUndefined();

    await all.continueHere("v1");
    expect(all.of("v1").follow).toBeNull();
    await until(() => all.about(id)?.ready === true);
    expect(userTexts(all, "v1")).toEqual(["the first", "the second", "the third"]);
    all.sendTo(id, "short");
    await until(() => all.about(id)?.ready === true && userTexts(all, "v1").length === 4);
  }, 45_000);

  it("is taken over where the terminal was ended for it", async () => {
    said("s1", ["the first"]);
    terminals = [{ pane: "t1", agent: "standin", session: "s1" }];
    const all = chats();
    const { chat } = await all.open({ agent: "standin", cwd, session: "s1" }, "v1");
    await until(() => all.of("v1").phase === "ready" && all.of("v1").follow !== null);
    await all.continueHere("v1", true);
    await until(() => all.about(chat)?.ready === true);
    expect(all.of("v1").follow).toBeNull();
    expect(userTexts(all, "v1")).toEqual(["the first"]);
  }, 30_000);

  it("is what the other views of a chat do once it goes to a terminal", async () => {
    said("s2", ["kept"]);
    const all = chats();
    const { chat } = await all.open({ agent: "standin", cwd, session: "s2" }, "v1");
    await until(() => all.about(chat)?.ready === true);
    await all.open({ chat }, "v2");
    const released = await all.release("v1");
    expect(released.session).toBe("s2");
    terminals = [{ pane: "t5", agent: "standin", session: "s2", title: "Standin" }];
    all.followTerminal(chat, "s2", "t5", "Standin", "v1");
    all.closed("v1");
    await until(() => all.of("v2").phase === "ready" && all.of("v2").follow !== null);
    expect(all.followed("v2")).toBe("t5");
    expect(userTexts(all, "v2")).toEqual(["kept"]);
  }, 30_000);

  it("goes on with the session itself where the terminal turns back into it", async () => {
    said("s4", ["in the terminal"]);
    terminals = [{ pane: "t2", agent: "standin", session: "s4", title: "Standin" }];
    const all = chats();
    const { chat } = await all.open({ agent: "standin", cwd, session: "s4" }, "v1");
    await until(() => all.of("v1").phase === "ready" && all.of("v1").follow !== null);
    expect(all.followerOf("standin", "s4")).toBe(chat);
    expect(all.followerOf("standin", "s1")).toBeUndefined();
    // The terminal's pane asks for that chat as it becomes a chat, and its program ends.
    const back = await all.open({ chat, agent: "standin", cwd, session: "s4", fromTerminal: true }, "v2");
    terminals = [];
    expect(back.chat).toBe(chat);
    // Nothing can be said until the agent gave the session again.
    expect(all.about(chat)?.ready).toBe(false);
    await until(() => all.about(chat)?.ready === true);
    expect(all.of("v1").follow).toBeNull();
    expect(all.of("v2").id).toBe(chat);
    expect(userTexts(all, "v1")).toEqual(["in the terminal"]);
    all.sendTo(chat, "short");
    await until(() => all.about(chat)?.ready === true && userTexts(all, "v2").length === 2);
  }, 30_000);

  it("is opened as it is where no terminal has the session any more", async () => {
    said("s3", ["on its own"]);
    const all = chats();
    const { chat } = await all.open({ agent: "standin", cwd, session: "s3" }, "v1");
    await until(() => all.about(chat)?.ready === true);
    expect(all.of("v1").follow).toBeNull();
    expect(userTexts(all, "v1")).toEqual(["on its own"]);
  }, 30_000);
});
