// The sessions a chat's agent keeps: listed a page at a time with where each is open now,
// and opened in the chat's place, from the chat that has one, or followed where a
// terminal has it. Against the stand-in agent, run as a real program.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Chats } from "../src/host/chats.ts";
import type { TerminalHold } from "../src/host/holders.ts";
import { type AgentDef, type ChatEvent, type Config, EMPTY_CONFIG, ERRORS } from "../src/shared.ts";
import { type FakeLume, installLume } from "./support/lume.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));

let fake: FakeLume;
let home: string;
let cwd: string;
let elsewhere: string;
/** What the views were sent, by view. */
let posted: Map<string, ChatEvent[]>;
/** The pane each view is in. */
let panes: Map<string, string>;
/** The terminals that run the stand-in on a session. */
let terminals: TerminalHold[];
let open: Chats[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lume-stand-in-"));
  cwd = mkdtempSync(join(tmpdir(), "lume-agents-sessions-"));
  elsewhere = mkdtempSync(join(tmpdir(), "lume-agents-elsewhere-"));
  fake = installLume({ "standin-acp": [process.execPath, AGENT] });
  posted = new Map();
  panes = new Map();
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
      post: async (instance: string, _event: string, data: ChatEvent) => {
        posted.set(instance, [...(posted.get(instance) ?? []), data]);
      },
      instances: async () => [...panes].map(([instance, pane]) => ({ instance, pane })),
    },
  });
  // Four sessions, the newest last: three in the folder and one in another.
  keep("s1", cwd, "the first", "2026-12-10T10:00:00.000Z");
  keep("s2", cwd, "the second", "2026-12-11T10:00:00.000Z");
  keep("s3", cwd, "the third", "2026-12-12T10:00:00.000Z");
  keep("s4", elsewhere, "somewhere else", "2026-12-13T10:00:00.000Z");
});

afterEach(() => {
  for (const one of open) one.shutdown();
  fake.cleanUp();
});

/** A session as the stand-in keeps it. */
function keep(id: string, folder: string, said: string, at: string): void {
  writeFileSync(join(home, `${id}.json`), JSON.stringify({ cwd: folder, turns: [{ user: said, agent: `About ${said}.` }], updatedAt: at }));
}

function standin(): AgentDef {
  return {
    id: "standin",
    label: "Standin",
    tui: { program: "standin", args: [] },
    acp: { program: "standin-acp", args: [] },
    resume: ["--resume", "{session}"],
    custom: true,
    env: { STAND_IN_HOME: home, STAND_IN_PAGE: "2" },
  };
}

function config(): Config {
  return {
    ...EMPTY_CONFIG,
    agents: Object.fromEntries(
      ["claude", "codex", "pi", "gemini", "opencode", "antigravity", "copilot", "cursor", "goose", "qwen"].map((id) => [id, { enabled: false }]),
    ),
    custom: [standin()],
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

async function until(done: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
  if (!done()) throw new Error("it did not happen in time");
}

/** Opens a view on a session, in a pane, and waits for its agent to be ready. */
async function view(all: Chats, instance: string, session: string | undefined, pane = `pane-${instance}`): Promise<string> {
  panes.set(instance, pane);
  const snapshot = await all.open({ agent: "standin", cwd, ...(session ? { session } : {}) }, instance);
  await until(() => all.about(snapshot.chat)?.ready === true || all.of(instance).follow !== null);
  await until(() => all.of(instance).phase === "ready");
  return snapshot.chat;
}

/** What a view was shown of what the user said, in order. */
const userTexts = (all: Chats, instance: string) =>
  all
    .of(instance)
    .conv.blocks.flatMap((block) => (block.t === "user" ? [block.text] : []));

describe("the sessions a chat lists", () => {
  it("come a page at a time, newest first, with the one the chat shows", async () => {
    const all = chats();
    await view(all, "v1", "s2");
    const first = await all.sessions("v1", "folder");
    expect(first.rows.map((row) => row.id)).toEqual(["s3", "s2"]);
    expect(first.rows[1]).toMatchObject({ id: "s2", cwd, title: "the second", current: true });
    expect(first.folder).toBe(cwd);
    expect(first.next).toBeDefined();
    const second = await all.sessions("v1", "folder", first.next);
    expect(second.rows.map((row) => row.id)).toEqual(["s1"]);
    expect(second.next).toBeUndefined();
    const everywhere = await all.sessions("v1", "all");
    expect(everywhere.rows.map((row) => row.id)).toEqual(["s4", "s3"]);
    expect(everywhere.folder).toBeUndefined();
  }, 30_000);

  it("say where each is open now: in another chat, or in a terminal", async () => {
    const all = chats();
    await view(all, "v1", "s2");
    const other = await view(all, "v2", "s3");
    terminals = [{ pane: "t9", agent: "standin", session: "s1", title: "Standin" }];
    const rows = [...(await all.sessions("v1", "folder")).rows, ...(await all.sessions("v1", "folder", "2")).rows];
    expect(rows.find((row) => row.id === "s3")?.holder).toMatchObject({ kind: "chat", chat: other, pane: "pane-v2" });
    expect(rows.find((row) => row.id === "s1")?.holder).toEqual({ kind: "terminal", pane: "t9", title: "Standin" });
    // The chat that asks is not where its own session is open elsewhere.
    expect(rows.find((row) => row.id === "s2")?.holder).toBeUndefined();
  }, 30_000);
});

describe("a session opened from the list", () => {
  it("takes the chat's place, with what was said in it, and the one before is let go of", async () => {
    const all = chats();
    const id = await view(all, "v1", "s2");
    expect(userTexts(all, "v1")).toEqual(["the second"]);
    expect(await all.openPast("v1", "s3", cwd, "load", false)).toEqual({});
    await until(() => all.of("v1").session === "s3" && all.of("v1").phase === "ready");
    expect(all.of("v1").id).toBe(id);
    expect(userTexts(all, "v1")).toEqual(["the third"]);
    // The views were told to forget what they showed.
    await until(() => (posted.get("v1") ?? []).flatMap((event) => event.ops).some((op) => op.o === "reset"));
    expect(readFileSync(join(home, "closed.log"), "utf8")).toContain("s2");
    // It goes on there: a message goes to the session that was opened.
    all.sendTo(id, "short");
    await until(() => all.of("v1").phase === "ready" && userTexts(all, "v1").length === 2);
  }, 30_000);

  it("that another chat has is shown from that chat, and a view that asks for it is given that chat", async () => {
    const all = chats();
    await view(all, "v1", "s2");
    const other = await view(all, "v2", "s3");
    expect(await all.openPast("v1", "s3", cwd, "share", false)).toEqual({ chat: other });
    const snapshot = await all.open({ agent: "standin", cwd, session: "s3" }, "v3");
    expect(snapshot.chat).toBe(other);
    expect(snapshot.meta.session).toBe("s3");
  }, 30_000);

  it("that a terminal has is not opened again, but can be followed", async () => {
    const all = chats();
    await view(all, "v1", "s2");
    terminals = [{ pane: "t9", agent: "standin", session: "s1", title: "Standin" }];
    await expect(all.openPast("v1", "s1", cwd, "load", false)).rejects.toMatchObject({
      code: ERRORS.inUse,
      data: { pane: "t9", kind: "terminal" },
    });
    await all.openPast("v1", "s1", cwd, "follow", false);
    await until(() => all.of("v1").phase === "ready" && userTexts(all, "v1").includes("the first"));
    expect(all.followed("v1")).toBe("t9");
    expect(() => all.sendTo(all.of("v1").id, "hello")).toThrowError(expect.objectContaining({ code: ERRORS.inUse }));
  }, 30_000);

  it("in a view whose chat another view shows too is given a chat of its own", async () => {
    const all = chats();
    const shared = await view(all, "v1", "s2");
    panes.set("v2", "pane-v2");
    await all.open({ chat: shared }, "v2");
    const opened = await all.openPast("v2", "s1", cwd, "load", false);
    expect(opened.chat).toBeDefined();
    expect(opened.chat).not.toBe(shared);
    await until(() => all.about(opened.chat as string)?.ready === true);
    expect(all.of("v2").session).toBe("s1");
    // The other view is left as it was.
    expect(all.of("v1").id).toBe(shared);
    expect(all.of("v1").session).toBe("s2");
  }, 30_000);

  it("stops a turn under way only where it was let", async () => {
    const all = chats();
    const id = await view(all, "v1", "s2");
    all.sendTo(id, "count slow");
    await expect(all.openPast("v1", "s3", cwd, "load", false)).rejects.toMatchObject({ code: ERRORS.busy });
    await all.openPast("v1", "s3", cwd, "load", true);
    await until(() => all.of("v1").session === "s3" && all.of("v1").phase === "ready");
    expect(userTexts(all, "v1")).toEqual(["the third"]);
  }, 30_000);
});
