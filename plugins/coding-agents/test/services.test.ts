// What other plugins are told they can address, what a new session is started with, and
// a conversation that is opened to say something: said once its agent is ready.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Chats } from "../src/host/chats.ts";
import { choicesOf, jobsOf, pickStart, shownText, startsOf } from "../src/host/services.ts";
import { type AgentDef, type ChatEvent, type Config, EMPTY_CONFIG, ERRORS, type Found, type Profile } from "../src/shared.ts";
import { type FakeLume, installLume } from "./support/lume.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "lume-agents-services-"));

let fake: FakeLume;
let home: string;
/** What the views were sent, in order. */
let posted: ChatEvent[];

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lume-stand-in-"));
  fake = installLume({ "standin-acp": [process.execPath, AGENT] });
  posted = [];
  // What a conversation asks of the application beside running its agent.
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
    },
  });
});

afterEach(() => fake.cleanUp());

function agent(id: string, acp: boolean, more: Partial<AgentDef> = {}): AgentDef {
  return {
    id,
    label: id[0]?.toUpperCase() + id.slice(1),
    tui: { program: id, args: [] },
    acp: acp ? { program: `${id}-acp`, args: [] } : null,
    resume: [],
    custom: true,
    ...more,
  };
}

const profiles: Profile[] = [
  { id: "review", name: "Code review", agent: "standin", mode: "read" },
  { id: "plain", name: "Plain", agent: "plain" },
  { id: "off", name: "Off", agent: "sleeper" },
];

function config(more: Partial<Config> = {}): Config {
  return {
    ...EMPTY_CONFIG,
    // The built-in agents are turned off, so that only these are spoken of.
    agents: Object.fromEntries(
      ["claude", "codex", "pi", "gemini", "opencode", "antigravity", "copilot", "cursor", "goose", "qwen"].map((id) => [id, { enabled: false }]),
    ),
    custom: [
      agent("standin", true, { env: { STAND_IN_HOME: home } }),
      agent("plain", false),
      agent("sleeper", true),
      agent("missing", true),
    ],
    profiles,
    workspaces: { ws: { enabled: { sleeper: false } } },
    ...more,
  };
}

const found = (one: AgentDef): Found => ({ tui: true, acp: one.acp !== null && one.id !== "missing" });

describe("what a new session can be started with", () => {
  it("is the profiles and then the agents that can be shown as a chat", () => {
    const starts = startsOf(config(), "ws", found).filter((one) => ["standin", "plain", "sleeper", "missing"].includes(one.agent));
    expect(starts).toEqual([
      { profile: "review", agent: "standin", label: "Code review" },
      { agent: "standin", label: "Standin" },
    ]);
  });

  it("names the profile each kind of work uses, where one is chosen and can be used", () => {
    expect(jobsOf(config(), "ws")).toEqual({});
    expect(jobsOf(config({ uses: { sessions: "review", review: "review", commit: "gone", pr: "off" } }), "ws")).toEqual({
      review: { profile: "review", label: "Code review" },
    });
    // A workspace turns a kind of work off by naming no profile for it.
    expect(jobsOf(config({ uses: { review: "review" }, workspaces: { ws: { uses: { review: "" } } } }), "ws")).toEqual({});
  });
});

describe("what a new session is started with", () => {
  const pick = (args: Parameters<typeof pickStart>[3], with_ = config()) => {
    const picked = pickStart(with_, "ws", found, args);
    return { agent: picked.agent.id, profile: picked.profile?.id };
  };

  it("is the profile that was named", () => {
    expect(pick({ profile: "review", agent: "plain", job: "commit" })).toEqual({ agent: "standin", profile: "review" });
  });

  it("is the profile of the kind of work, or nothing where none is chosen", () => {
    expect(pick({ job: "review" }, config({ uses: { review: "review" } }))).toEqual({ agent: "standin", profile: "review" });
    expect(() => pick({ job: "review" })).toThrowError(expect.objectContaining({ code: ERRORS.jobOff }));
  });

  it("is the agent that was named, as it is", () => {
    expect(pick({ agent: "standin" })).toEqual({ agent: "standin", profile: undefined });
    // A kind of work named with an agent only says what it is for.
    expect(pick({ agent: "standin", job: "review" })).toEqual({ agent: "standin", profile: undefined });
  });

  it("is what new sessions use where nothing is named", () => {
    expect(pick({}, config({ uses: { sessions: "review" } }))).toEqual({ agent: "standin", profile: "review" });
    expect(pick({}, config({ defaults: { agent: "standin" } }))).toEqual({ agent: "standin", profile: undefined });
  });

  it("is an agent whose own program is there, in a terminal, with or without a chat", () => {
    expect(pick({ agent: "plain", form: "terminal" })).toEqual({ agent: "plain", profile: undefined });
    expect(pick({ profile: "plain", form: "terminal" })).toEqual({ agent: "plain", profile: "plain" });
    expect(pick({ agent: "missing", form: "terminal" })).toEqual({ agent: "missing", profile: undefined });
    const gone = (one: AgentDef): Found => (one.id === "plain" ? { tui: false, acp: false } : found(one));
    expect(() => pickStart(config(), "ws", gone, { agent: "plain", form: "terminal" })).toThrowError(
      expect.objectContaining({ code: ERRORS.notInstalled, message: expect.stringContaining("in a terminal") }),
    );
  });

  it("is never an agent that has only a terminal, is turned off, or is not there", () => {
    expect(() => pick({ profile: "plain" })).toThrowError(expect.objectContaining({ code: ERRORS.notInstalled }));
    expect(() => pick({ agent: "missing" })).toThrowError(expect.objectContaining({ code: ERRORS.notInstalled }));
    expect(() => pick({ profile: "off" })).toThrowError(expect.objectContaining({ code: ERRORS.noProfile }));
    expect(() => pick({ profile: "nobody" })).toThrowError(expect.objectContaining({ code: ERRORS.noProfile }));
    expect(() => pick({ agent: "nobody" })).toThrowError(expect.objectContaining({ code: ERRORS.unknown }));
  });
});

describe("what a menu of new sessions in a folder offers", () => {
  const ours = (choices: ReturnType<typeof choicesOf>) => choices.filter((one) => ["standin", "plain", "sleeper", "missing"].includes(one.agent));

  it("is each agent there in each form it can open in, the one new sessions use first", () => {
    expect(ours(choicesOf(config(), "ws", found))).toEqual([
      { agent: "standin", label: "Standin", form: "chat" },
      { agent: "standin", label: "Standin", form: "terminal" },
      { agent: "plain", label: "Plain", form: "terminal" },
      { agent: "missing", label: "Missing", form: "terminal" },
    ]);
    const plainFirst = ours(choicesOf(config({ defaults: { agent: "plain" } }), "ws", found));
    expect(plainFirst.map((one) => `${one.agent}:${one.form}`)).toEqual([
      "plain:terminal",
      "standin:chat",
      "standin:terminal",
      "missing:terminal",
    ]);
  });

  it("starts the agent new sessions use with the profile chosen for them", () => {
    const withProfile = ours(choicesOf(config({ uses: { sessions: "review" } }), "ws", found));
    expect(withProfile.slice(0, 2)).toEqual([
      { agent: "standin", profile: "review", label: "Standin", form: "chat" },
      { agent: "standin", profile: "review", label: "Standin", form: "terminal" },
    ]);
    expect(withProfile.slice(2).every((one) => one.profile === undefined)).toBe(true);
  });

  it("leaves out an agent that is not there or may not be, and one that is turned off", () => {
    const unsure = (one: AgentDef): Found =>
      one.id === "missing" ? { tui: false, acp: false, unknown: true } : one.id === "plain" ? { tui: false, acp: false } : found(one);
    expect(ours(choicesOf(config(), "ws", unsure)).map((one) => `${one.agent}:${one.form}`)).toEqual(["standin:chat", "standin:terminal"]);
  });
});

describe("the start of a message, as it is shown before it is sent", () => {
  it("is the message where it is short, and its start with what is left out where it is long", () => {
    expect(shownText("  Fix this.\n")).toBe("Fix this.");
    const long = shownText("x".repeat(1000));
    expect(long.startsWith("x".repeat(600))).toBe(true);
    expect(long).toContain("(400 more characters)");
    expect(long.length).toBeLessThan(1000);
  });
});

describe("a conversation opened to say something", () => {
  function chats(with_: Config = config()): Chats {
    return new Chats({
      config: async () => with_,
      workspace: async () => ({ key: "ws", name: "ws", root: cwd }),
      found: async (one) => found(one),
      prefs: async () => ({ diffLayout: "unified", autoWarned: false }),
      folder: async () => cwd,
      offered: () => {},
    });
  }

  const standin = (args: string[] = []) => {
    const base = config();
    return {
      ...base,
      custom: base.custom.map((one) =>
        one.id === "standin" ? { ...one, acp: { program: "standin-acp", args } } : one,
      ),
      profiles: [...profiles, { id: "noted", name: "Noted", agent: "standin", notes: "Keep it short." }],
    };
  };

  /** The blocks of a conversation, as the views were told of them. */
  const userTexts = () =>
    posted.flatMap((event) => event.ops).flatMap((op) => (op.o === "block" && op.block.t === "user" ? [op.block.text] : []));

  async function until(done: () => boolean, ms = 8_000): Promise<void> {
    const end = Date.now() + ms;
    while (!done() && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 20));
    if (!done()) throw new Error("it did not happen in time");
  }

  it("says it once its agent is ready, and tells whoever waits", async () => {
    const all = chats(standin());
    const told: [boolean, string | undefined][] = [];
    all.expect("k1", "a short one, please", (sent, message) => told.push([sent, message]));
    const snapshot = await all.open({ agent: "standin", profile: "noted", cwd, kick: "k1" }, "view-1");
    // Nothing is said before the agent runs.
    expect(snapshot.meta.phase).toBe("starting");
    expect(told).toEqual([]);
    expect(all.about(snapshot.chat)).toMatchObject({ agent: "standin", busy: true, ready: false });
    await until(() => told.length > 0);
    expect(told).toEqual([[true, undefined]]);
    await until(() => all.about(snapshot.chat)?.ready === true);
    expect(userTexts()).toEqual(["a short one, please"]);
    // The view comes back with the same name for its first message: it is not said again.
    await all.open({ chat: snapshot.chat, agent: "standin", cwd, kick: "k1" }, "view-1");
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(userTexts()).toEqual(["a short one, please"]);
    all.shutdown();
  });

  it("tells why where the agent cannot be started", async () => {
    const all = chats(standin(["--auth-pick"]));
    const told: [boolean, string | undefined][] = [];
    all.expect("k2", "hello", (sent, message) => told.push([sent, message]));
    await all.open({ agent: "standin", cwd, kick: "k2" }, "view-2");
    await until(() => told.length > 0);
    expect(told[0]?.[0]).toBe(false);
    expect(told[0]?.[1]).toContain("wants you to sign in first");
    expect(userTexts()).toEqual([]);
    all.shutdown();
  });

  it("does not say what nobody waits for any more", async () => {
    const all = chats(standin());
    const told: boolean[] = [];
    all.expect("k3", "a short one", (sent) => told.push(sent));
    all.forget("k3");
    const snapshot = await all.open({ agent: "standin", cwd, kick: "k3" }, "view-3");
    await until(() => all.about(snapshot.chat)?.ready === true);
    expect(told).toEqual([]);
    expect(userTexts()).toEqual([]);
    all.shutdown();
  });

  it("takes a message by the conversation's id, and not in the middle of a turn", async () => {
    const all = chats(standin());
    const snapshot = await all.open({ agent: "standin", cwd }, "view-4");
    await until(() => all.about(snapshot.chat)?.ready === true);
    all.sendTo(snapshot.chat, "count slow");
    expect(all.about(snapshot.chat)).toMatchObject({ busy: true, ready: false });
    expect(() => all.sendTo(snapshot.chat, "another")).toThrowError(expect.objectContaining({ code: ERRORS.busy }));
    expect(() => all.sendTo("nobody", "hello")).toThrowError(expect.objectContaining({ code: ERRORS.noSession }));
    expect(all.about("nobody")).toBeNull();
    all.shutdown();
  });
});
