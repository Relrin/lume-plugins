// Starting an agent's program and opening its session, against the stand-in agent run as
// a real program: which name it is found under, what it is started with, signing in,
// going on with a conversation, the agent's own options, and letting go of the session.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Conversation } from "../src/host/conversation.ts";
import { type Link, LinkFailure, openLink } from "../src/host/link.ts";
import { type Opened, openSession, type Wanted } from "../src/host/opening.ts";
import type { AgentDef } from "../src/shared.ts";
import { type FakeLume, installLume } from "./support/lume.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "lume-agents-link-"));

let fake: FakeLume;
/** Where the stand-in agent keeps its sessions and whether it is signed in, per test. */
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lume-stand-in-"));
  fake = installLume({ "standin-acp": [process.execPath, AGENT], "standin-old": [process.execPath, AGENT] }, ["standin-shut"]);
});

afterEach(() => fake.cleanUp());

function agent(args: string[] = [], more: Partial<AgentDef> = {}): AgentDef {
  return {
    id: "standin",
    label: "Stand-in",
    tui: { program: "standin", args: ["--tui"] },
    acp: { program: "standin-acp", args },
    resume: [],
    ...more,
  };
}

interface Opening {
  link: Link;
  conv: Conversation;
  ended: (number | null)[];
  open(want?: Partial<Wanted>): Promise<Opened>;
  /** The session the conversation's updates are taken from, as the opening set it. */
  session(): string | undefined;
}

async function start(def: AgentDef, conv = new Conversation(), env: Record<string, string> = {}): Promise<Opening> {
  const ended: (number | null)[] = [];
  let session: string | undefined;
  const link = await openLink(
    def,
    cwd,
    { STAND_IN_HOME: home, ...env },
    undefined,
    {
      update: (_session, update) => conv.apply(update, Date.now()),
      permission: async () => ({ outcome: "selected", optionId: "yes" }),
      ended: (code) => ended.push(code),
    },
  );
  return {
    link,
    conv,
    ended,
    session: () => session,
    open: (want = {}) =>
      openSession(
        link.client,
        { cwd, fromTerminal: false, label: def.label, ...want },
        {
          conv,
          session: (id) => {
            session = id;
          },
          now: () => Date.now(),
          live: () => true,
        },
      ),
  };
}

/** A conversation with one turn in it, as it was kept, and the agent's name for it. */
async function kept(def: AgentDef): Promise<{ session: string; conv: Conversation }> {
  const first = await start(def);
  const opened = await first.open();
  if (opened.kind !== "ready") throw new Error("the stand-in agent opened no session");
  first.conv.setup(opened.setup);
  first.conv.user("a short one", undefined, Date.now());
  await first.link.client.prompt(opened.session, [{ type: "text", text: "a short one" }]);
  first.conv.endTurn(Date.now(), false);
  await first.link.stop("the test goes on");
  return { session: opened.session, conv: new Conversation(first.conv.blocks) };
}

describe("an agent's program, started", () => {
  it("is given the agent's own variables", async () => {
    const o = await start(agent(), new Conversation(), { STAND_IN_NOTE: "from the settings" });
    expect(fake.started[0]?.env).toMatchObject({ STAND_IN_NOTE: "from the settings" });
    // And they reached it: the agent says what it found.
    expect(o.link.init.agentInfo?._meta).toEqual({ note: "from the settings" });
    expect(o.link.program).toBe("standin-acp");
  });

  it("is found under an older name when its own is not on the machine", async () => {
    const o = await start(agent([], { acp: { program: "standin-new", args: [] }, acpFallbacks: ["standin-old"] }));
    expect(o.link.program).toBe("standin-old");
  });

  it("says apart a program that is missing and one that may not be run", async () => {
    const missing = openLink(agent([], { acp: { program: "nowhere", args: [] } }), cwd, {}, undefined, {
      update: () => {},
      permission: async () => ({ outcome: "cancelled" }),
      ended: () => {},
    });
    await expect(missing).rejects.toMatchObject({ kind: "not_found" });
    const shut = openLink(agent([], { acp: { program: "standin-shut", args: [] }, acpFallbacks: ["nowhere"] }), cwd, {}, undefined, {
      update: () => {},
      permission: async () => ({ outcome: "cancelled" }),
      ended: () => {},
    });
    await expect(shut).rejects.toBeInstanceOf(LinkFailure);
    await expect(shut).rejects.toMatchObject({ kind: "denied" });
  });

  it("starts its program in the distribution it is asked to, and says where it may not run yet", async () => {
    type Spawn = (program: string, args: string[], options: Record<string, unknown>) => Promise<unknown>;
    const lume = (globalThis as unknown as { lume: { LumeError: new (code: string, message: string) => Error; process: { spawn: Spawn } } }).lume;
    const spawn = lume.process.spawn;
    const asked: Record<string, unknown>[] = [];
    lume.process.spawn = async (_program, _args, options) => {
      asked.push(options);
      throw new lume.LumeError("machine_not_allowed", "not allowed on Debian");
    };
    try {
      const there = openLink(agent(), "/home/me/proj", {}, "wsl:Debian", {
        update: () => {},
        permission: async () => ({ outcome: "cancelled" }),
        ended: () => {},
      });
      await expect(there).rejects.toMatchObject({ kind: "machine" });
      // Asked once: no other name is tried where the machine is what stands in the way.
      expect(asked).toEqual([{ cwd: "/home/me/proj", machine: "wsl:Debian" }]);
    } finally {
      lume.process.spawn = spawn;
    }
  });

  it("says a program that is no agent did not answer as one, with what it wrote", async () => {
    const noAgent = openLink(agent(["--version"]), cwd, {}, undefined, {
      update: () => {},
      permission: async () => ({ outcome: "cancelled" }),
      ended: () => {
        throw new Error("a program that never answered has not ended a conversation");
      },
    });
    await expect(noAgent).rejects.toMatchObject({ kind: "greeting" });
  });

  it("tells of a program that ends by itself, once", async () => {
    const o = await start(agent());
    const opened = await o.open();
    if (opened.kind !== "ready") throw new Error("no session");
    await expect(o.link.client.prompt(opened.session, [{ type: "text", text: "fail now" }])).rejects.toBeTruthy();
    while (o.ended.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
    expect(o.ended).toEqual([3]);
    expect(o.link.stderr()).toContain("asked to fail");
  });

  it("has the agent let go of the session before its program is ended", async () => {
    const o = await start(agent());
    const opened = await o.open();
    if (opened.kind !== "ready") throw new Error("no session");
    expect(o.link.client.canClose).toBe(true);
    await o.link.stop("the view was closed", opened.session);
    expect(readFileSync(join(home, "closed.log"), "utf8").trim()).toBe(opened.session);
    expect(fake.started[0]?.killed).toBe(true);
    // Stopped by the plugin, it is not told of as having ended by itself.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(o.ended).toEqual([]);
  });
});

describe("signing in on the way to a session", () => {
  it("signs in the agent's own way and asks again, once", async () => {
    const o = await start(agent(["--auth"]));
    // It names a way of its own and one for a terminal: the first needs no choice.
    expect(o.link.client.authMethods.map((method) => method.type ?? "agent")).toEqual(["agent", "terminal"]);
    const opened = await o.open();
    expect(opened.kind).toBe("ready");
    expect(readFileSync(join(home, "signed-in"), "utf8")).toBe("agent-login");
  });

  it("leaves the choice to the user when the agent names several ways of its own", async () => {
    const o = await start(agent(["--auth-pick"]));
    const opened = await o.open();
    expect(opened).toMatchObject({ kind: "sign-in" });
    expect(opened.kind === "sign-in" && opened.methods.map((method) => method.id)).toEqual([
      "agent-login",
      "agent-sso",
      "terminal-login",
    ]);
    expect(existsSync(join(home, "signed-in"))).toBe(false);
    expect(o.session()).toBeUndefined();
  });

  it("signs in the way the user picked", async () => {
    const o = await start(agent(["--auth-pick"]));
    const opened = await o.open({ signInWith: "agent-sso" });
    expect(opened.kind).toBe("ready");
    expect(readFileSync(join(home, "signed-in"), "utf8")).toBe("agent-sso");
  });

  it("never asks the agent for a way that is done in a terminal", async () => {
    const o = await start(agent(["--auth-pick"]));
    const opened = await o.open({ signInWith: "terminal-login" });
    expect(opened.kind).toBe("sign-in");
    expect(existsSync(join(home, "signed-in"))).toBe(false);
  });

  it("keeps what Lume has of a conversation when signing in stands in the way of it", async () => {
    const before = await kept(agent());
    const o = await start(agent(["--auth-pick"]), before.conv);
    const blocks = before.conv.blocks.slice();
    const opened = await o.open({ session: before.session, fromTerminal: true });
    expect(opened.kind).toBe("sign-in");
    expect(before.conv.blocks).toEqual(blocks);
    // And the conversation is still the one to go on with, once signed in.
    expect(o.session()).toBe(before.session);
    const resumed = await start(agent(["--auth-pick"]), before.conv);
    expect(await resumed.open({ session: before.session, signInWith: "agent-login" })).toMatchObject({
      kind: "ready",
      how: "resume",
      session: before.session,
    });
  });
});

describe("going on with a conversation", () => {
  it("goes on where Lume has the conversation, without the agent giving it again", async () => {
    const before = await kept(agent());
    const blocks = before.conv.blocks.slice();
    before.conv.drain();
    const o = await start(agent(), before.conv);
    const opened = await o.open({ session: before.session });
    expect(opened).toMatchObject({ kind: "ready", how: "resume", session: before.session });
    expect(before.conv.blocks).toEqual(blocks);
    // Nothing was taken away and put back for the views either.
    expect(before.conv.drain()).toEqual([]);
    expect(o.session()).toBe(before.session);
  });

  it("has the agent give the conversation again when Lume has nothing of it", async () => {
    const before = await kept(agent());
    const o = await start(agent());
    const opened = await o.open({ session: before.session });
    expect(opened).toMatchObject({ kind: "ready", how: "load" });
    expect(o.conv.blocks.map((block) => block.t)).toEqual(["user", "text"]);
  });

  it("has the agent give it again when it went on in the agent's terminal", async () => {
    const before = await kept(agent());
    const o = await start(agent(), before.conv);
    const opened = await o.open({ session: before.session, fromTerminal: true });
    expect(opened).toMatchObject({ kind: "ready", how: "load" });
    expect(before.conv.blocks[1]).toMatchObject({ t: "text", md: "Done: the rounding is fixed." });
  });

  it("takes the folder's latest conversation for a terminal's only if it went on since the agent started there", async () => {
    const before = await kept(agent());
    // The terminal's agent started before the conversation went on: it is the terminal's.
    const older = await start(agent());
    expect(await older.open({ fromTerminal: true, terminalStarted: Date.now() - 60_000 })).toMatchObject({
      kind: "ready",
      how: "load",
      session: before.session,
    });
    await older.link.stop("the test goes on");
    // It started after: nothing was said in the terminal yet, so the chat is a new one, unannounced.
    const fresh = await start(agent());
    const opened = await fresh.open({ fromTerminal: true, terminalStarted: Date.now() + 60_000 });
    expect(opened).toMatchObject({ kind: "ready", how: "new" });
    expect(opened.kind === "ready" && opened.session).not.toBe(before.session);
    expect(opened.kind === "ready" && opened.note).toBeUndefined();
    expect(fresh.conv.blocks).toEqual([]);
  });

  it("loads with an agent that cannot go on as it stands", async () => {
    const before = await kept(agent());
    const o = await start(agent(["--no-resume"]), before.conv);
    expect(o.link.client.canResume).toBe(false);
    const opened = await o.open({ session: before.session });
    expect(opened).toMatchObject({ kind: "ready", how: "load" });
  });

  it("goes on as it stands with an agent that cannot give a conversation again", async () => {
    const before = await kept(agent());
    const o = await start(agent(["--no-load"]));
    const opened = await o.open({ session: before.session });
    expect(opened).toMatchObject({ kind: "ready", how: "resume" });
  });

  it("starts anew, and says so, when the conversation is gone", async () => {
    const before = await kept(agent());
    const blocks = before.conv.blocks.slice();
    const o = await start(agent(), before.conv);
    const opened = await o.open({ session: "no-such-session" });
    expect(opened).toMatchObject({ kind: "ready", how: "new" });
    expect(opened.kind === "ready" && opened.note).toContain("could not be opened again");
    expect(opened.kind === "ready" && opened.session).not.toBe("no-such-session");
    // What Lume kept is shown still.
    expect(before.conv.blocks).toEqual(blocks);
  });
});

describe("the agent's own options", () => {
  it("keeps the ones that are not the mode, the model or the effort, in the agent's order", async () => {
    const o = await start(agent());
    const opened = await o.open();
    if (opened.kind !== "ready") throw new Error("no session");
    o.conv.setup(opened.setup);
    expect(o.conv.offer.options.map((option) => [option.id, option.type, option.value, option.category])).toEqual([
      ["context", "select", "standard", "model_config"],
      ["brave", "boolean", false, undefined],
      ["verbosity", "select", "normal", undefined],
    ]);
    // A list given in groups is one list here.
    expect(o.conv.offer.options[2]?.choices?.map((choice) => choice.id)).toEqual(["quiet", "normal", "loud"]);
    // The three that have pickers of their own are not among them.
    expect(o.conv.sources).toEqual({ model: "model", effort: "effort" });
  });

  it("turns one on and off, and sets another, as the protocol has it", async () => {
    const o = await start(agent());
    const opened = await o.open();
    if (opened.kind !== "ready") throw new Error("no session");
    o.conv.setup(opened.setup);
    const value = (id: string) => o.conv.offer.options.find((option) => option.id === id)?.value;

    o.conv.config((await o.link.client.setConfig(opened.session, "brave", true)) ?? []);
    expect(value("brave")).toBe(true);
    o.conv.config((await o.link.client.setConfig(opened.session, "verbosity", "loud")) ?? []);
    expect(value("verbosity")).toBe("loud");
    expect(value("brave")).toBe(true);
    // It is still set after a turn.
    await o.link.client.prompt(opened.session, [{ type: "text", text: "a short one" }]);
    o.conv.config((await o.link.client.setConfig(opened.session, "brave", false)) ?? []);
    expect(value("brave")).toBe(false);
    expect(value("verbosity")).toBe("loud");
    // The agent holds the client to the protocol: on and off is not a word.
    await expect(o.link.client.setConfig(opened.session, "brave", "true")).rejects.toMatchObject({ code: -32602 });
  });

  it("follows the agent when it changes an option by itself", async () => {
    const o = await start(agent());
    const opened = await o.open();
    if (opened.kind !== "ready") throw new Error("no session");
    o.conv.setup(opened.setup);
    o.conv.offerChanged = false;
    await o.link.client.prompt(opened.session, [{ type: "text", text: "be brave" }]);
    expect(o.conv.offer.options.find((option) => option.id === "brave")?.value).toBe(true);
    expect(o.conv.offerChanged).toBe(true);
  });
});
