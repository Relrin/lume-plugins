// The plugin's code from end to end, with the application and the Coding agents plugin
// stood in: a run is started from the panel, its agents change state and write their
// notes, and what the agents are told, and when, is read back.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AGENTS, CALLS, type Pipeline, type Shown, type Step } from "../src/shared.ts";

class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Agent {
  key: string;
  pane: string;
  kind: "chat" | "terminal";
  label: string;
  title: string;
  state: string;
  place?: { machine: string; label: string };
}

interface Sent {
  readonly pane: string;
  readonly text: string;
  readonly permit: string | undefined;
}

type Handler = (args: unknown) => unknown;

/** The application and the agents, as far as the plugin's code asks of them. */
function world() {
  const agents: Agent[] = [
    { key: "k1", pane: "1", kind: "terminal", label: "Claude Code", title: "backend", state: "idle" },
    { key: "k2", pane: "2", kind: "terminal", label: "Codex", title: "client", state: "idle" },
  ];
  const sent: Sent[] = [];
  const files = new Map<string, string>();
  const elsewhere: { machine: string; script: string; args: string[] }[] = [];
  const handlers = new Map<string, Handler>();
  const commands = new Map<string, Handler>();
  const status = new Map<string, { text?: string }>();
  const toasts: string[] = [];
  const asked: { permits: unknown[]; machines: string[]; ended: unknown[] } = { permits: [], machines: [], ended: [] };
  const ticks: (() => void)[] = [];
  const kv = new Map<string, unknown>();
  /** What the next sends fail with, first to last. */
  const refusals: LumeError[] = [];
  let permit: string | null = "permit-1";

  const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
  const call = async (plugin: string, name: string, args?: Record<string, unknown>): Promise<unknown> => {
    expect(plugin).toBe(AGENTS);
    switch (name) {
      case "sessions":
        return agents.map((one) => ({ ...one }));
      case "targets":
        return { starts: [{ agent: "claude", label: "Claude Code" }] };
      case "permit":
        asked.permits.push(args);
        return { permit, minutes: 240 };
      case "permit.end":
        asked.ended.push(args);
        return null;
      case "send": {
        const refusal = refusals.shift();
        if (refusal) throw refusal;
        sent.push({ pane: String(args?.["pane"]), text: String(args?.["text"]), permit: args?.["permit"] as string | undefined });
        return { ticket: `t${sent.length}` };
      }
      case "outcome":
        return { state: "sent" };
      case "reply":
        return { text: "the last reply" };
      default:
        throw new LumeError("not_found", `no service ${name}`);
    }
  };

  vi.stubGlobal("lume", {
    LumeError,
    self: { id: "addons.pipelines" },
    log: { warn: () => {}, info: () => {} },
    kv: { get: async (key: string) => kv.get(key) ?? null, set: async (key: string, value: unknown) => void kv.set(key, JSON.parse(JSON.stringify(value))) },
    timers: {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
      setInterval: (run: () => void) => ticks.push(run),
      clearInterval: () => {},
    },
    services: { call, onEvent: () => {} },
    views: { handle: (name: string, handler: Handler) => void handlers.set(name, handler), post: async () => {} },
    commands: { register: (name: string, handler: Handler) => void commands.set(name, handler), execute: async () => null },
    status: {
      set: async (id: string, value: { text?: string }, pane?: string) => void status.set(pane === undefined ? id : `${id}@${pane}`, value),
      clear: async (id: string, pane?: string) => void status.delete(pane === undefined ? id : `${id}@${pane}`),
    },
    ui: { toast: async (text: string) => void toasts.push(text) },
    layout: { apply: async () => null },
    panes: { text: async () => "$ cargo test\nok\n", focused: async () => ({ pane: "1" }) },
    machines: {
      list: async () => [{ machine: "wsl:Ubuntu", label: "Ubuntu", kind: "wsl", allowed: false }],
      allow: async (machine: string) => {
        asked.machines.push(machine);
        return true;
      },
    },
    fs: {
      read: async (path: string) => {
        const text = files.get(path);
        if (text === undefined) throw new LumeError("not_found", "no such file");
        return text;
      },
      // As the application's own: a file is written only into a folder that is there.
      write: async (path: string, text: string) => {
        if (![...files.keys()].some((other) => folder(other) === folder(path))) throw new LumeError("not_found", "no such folder");
        files.set(path, text);
      },
    },
    process: {
      run: async (_program: string, args: string[], options: { machine: string }) => {
        elsewhere.push({ machine: options.machine, script: args[1] ?? "", args: args.slice(3) });
        return { code: 0, stdout: "", stderr: "" };
      },
    },
  });

  /** Lets everything that was started run to its end. */
  const settle = async () => {
    for (let turn = 0; turn < 12; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  };
  return {
    agents,
    sent,
    files,
    elsewhere,
    status,
    toasts,
    asked,
    kv,
    refusals,
    settle,
    noPermit: () => {
      permit = null;
    },
    view: async <T = unknown>(name: string, args?: unknown) => (await handlers.get(name)?.(args)) as T,
    command: async <T = unknown>(name: string, args?: unknown) => (await commands.get(name)?.(args)) as T,
    /** The agent in a pane now stands so, and the plugin's code looks. */
    stands: async (pane: string, state: string) => {
      const agent = agents.find((one) => one.pane === pane);
      if (agent) agent.state = state;
      ticks[ticks.length - 1]?.();
      await settle();
    },
    load: async () => {
      await import("../src/host.ts");
      await settle();
    },
  };
}

function step(id: string, pane: string, after: string[] = [], more: Partial<Step> = {}): Step {
  return { id, name: id === "a" ? "Backend" : "Client", target: { kind: "pane", pane }, after, gate: "auto", include: { comments: true }, ...more };
}

const noteOf = (run: string, id: string) => `\${home}/.lume/handoffs/${run}.${id}.md`;

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

async function started(of: ReturnType<typeof world>, pipeline: Pipeline): Promise<string> {
  await of.load();
  await of.view(CALLS.save, { pipeline });
  const { run } = await of.view<{ run: string }>(CALLS.run, { id: pipeline.id });
  await of.settle();
  return run;
}

describe("a run with a handoff the developer reviews", () => {
  const pipeline: Pipeline = {
    id: "p1",
    name: "Backend, then client",
    steps: [step("a", "1", [], { task: "Add the login endpoint." }), step("b", "2", ["a"], { gate: "review", task: "Call it from the client." })],
  };

  it("asks once for its agents, tells the first its work, and waits at the handoff", async () => {
    const of = world();
    const run = await started(of, pipeline);
    expect(of.asked.permits).toHaveLength(1);
    expect((of.asked.permits[0] as { panes: string[] }).panes).toEqual(["1", "2"]);
    expect(of.sent).toHaveLength(1);
    expect(of.sent[0]).toMatchObject({ pane: "1", permit: "permit-1" });
    expect(of.sent[0]?.text).toContain("Add the login endpoint.");
    expect(of.sent[0]?.text).toContain(`~/.lume/handoffs/${run}.a.md`);

    await of.stands("1", "work");
    of.files.set(noteOf(run, "a"), "## What changed\nPOST /login now returns a token.");
    await of.stands("1", "done");

    // Nothing reaches the second agent before the developer has read the note.
    expect(of.sent).toHaveLength(1);
    expect(of.status.get("runs")?.text).toBe("1");
    expect(of.toasts.some((text) => text.includes("ready for you to read"))).toBe(true);
    const shown = await of.view<Shown>(CALLS.state);
    expect(shown.runs[0]?.steps.map((one) => one.state)).toEqual(["done", "review"]);
  });

  it("delivers the note with the developer's comments, kept apart from the report", async () => {
    const of = world();
    const run = await started(of, pipeline);
    await of.stands("1", "work");
    of.files.set(noteOf(run, "a"), "## What changed\nPOST /login now returns a token.");
    await of.stands("1", "done");

    await of.view(CALLS.deliver, { run, step: "b", edited: { a: "## What changed\nPOST /login returns a JWT." }, said: "Do not touch the settings screen." });
    await of.settle();

    expect(of.sent).toHaveLength(2);
    expect(of.sent[1]).toMatchObject({ pane: "2", permit: "permit-1" });
    expect(of.sent[1]?.text).toContain("Call it from the client.");
    expect(of.sent[1]?.text).toContain(`~/.lume/handoffs/${run}.b.in.md`);
    const handed = of.files.get(`\${home}/.lume/handoffs/${run}.b.in.md`) ?? "";
    expect(handed).toContain("## From the developer");
    expect(handed).toContain("Do not touch the settings screen.");
    expect(handed).toContain("returns a JWT.");
    expect(handed).not.toContain("returns a token.");
    expect(handed.indexOf("From the developer")).toBeLessThan(handed.indexOf("Report from"));

    await of.stands("2", "work");
    of.files.set(noteOf(run, "b"), "## What changed\nThe client signs in.");
    await of.stands("2", "idle");
    const shown = await of.view<Shown>(CALLS.state);
    expect(shown.runs[0]?.state).toBe("done");
    expect(of.asked.ended).toEqual([{ permit: "permit-1" }]);
    expect(of.status.get("runs")?.text).toBe("");
    expect(of.status.has("step@1")).toBe(false);
  });

  it("goes on after the plugin's code was stopped and started again", async () => {
    const of = world();
    const run = await started(of, pipeline);
    await of.stands("1", "work");

    vi.resetModules();
    of.files.set(noteOf(run, "a"), "note");
    const agent = of.agents.find((one) => one.pane === "1");
    if (agent) agent.state = "done";
    await of.load();

    const shown = await of.view<Shown>(CALLS.state);
    expect(shown.runs[0]?.steps.map((one) => one.state)).toEqual(["done", "review"]);
  });
});

describe("a run that passes its handoff on at once", () => {
  const pipeline: Pipeline = {
    id: "p2",
    name: "WSL to Windows",
    steps: [step("a", "1", [], { task: "Do the backend." }), step("b", "2", ["a"], { comment: "Run the client tests." })],
  };

  it("tells the second agent as soon as the first has stopped with its note written", async () => {
    const of = world();
    const run = await started(of, pipeline);
    await of.stands("1", "work");
    of.files.set(noteOf(run, "a"), "the backend note");
    await of.stands("1", "done");
    expect(of.sent.map((one) => one.pane)).toEqual(["1", "2"]);
    expect(of.files.get(`\${home}/.lume/handoffs/${run}.b.in.md`)).toContain("Run the client tests.");
  });

  it("reads and writes the notes with the shell where an agent is on another machine", async () => {
    const of = world();
    const first = of.agents[0];
    if (first) first.place = { machine: "wsl:Ubuntu", label: "Ubuntu" };
    await started(of, pipeline);
    expect(of.asked.machines).toEqual(["wsl:Ubuntu"]);
    await of.stands("1", "work");
    await of.stands("1", "done");
    expect(of.elsewhere.some((one) => one.machine === "wsl:Ubuntu" && one.script.includes('[ -f "$HOME/$1" ]'))).toBe(true);
  });

  it("gives the handoff with the message where its file cannot be written here", async () => {
    const of = world();
    const first = of.agents[0];
    if (first) first.place = { machine: "wsl:Ubuntu", label: "Ubuntu" };
    // The first agent's note is in WSL, and no agent on this PC has made the notes' folder yet.
    const process = (globalThis as unknown as { lume: { process: { run: unknown } } }).lume.process;
    process.run = async (_program: string, args: string[]) => ({ code: 0, stderr: "", stdout: (args[1] ?? "").includes("head -c") ? "the backend note" : "" });
    await started(of, pipeline);
    await of.stands("1", "work");
    await of.stands("1", "done");
    expect(of.sent).toHaveLength(2);
    expect(of.sent[1]?.text).toContain("-----\n# Handoff");
    expect(of.sent[1]?.text).toContain("the backend note");
  });

  it("holds the handoff while the second agent is busy, and sends it when it is ready", async () => {
    const of = world();
    const run = await started(of, pipeline);
    await of.stands("1", "work");
    of.files.set(noteOf(run, "a"), "note");
    of.refusals.push(new LumeError("agents.busy", "The agent is at work."));
    const second = of.agents[1];
    if (second) second.state = "work";
    await of.stands("1", "done");
    expect(of.sent).toHaveLength(1);
    await of.stands("2", "idle");
    expect(of.sent.map((one) => one.pane)).toEqual(["1", "2"]);
  });

  it("runs without the developer's word for its sends, each then asked by Coding agents", async () => {
    const of = world();
    of.noPermit();
    await started(of, pipeline);
    expect(of.sent[0]?.permit).toBeUndefined();
  });
});

describe("handing one agent's work to another from a pane's menu", () => {
  it("leaves the first agent at its work, asks it for its note when ready, then waits for the developer", async () => {
    const of = world();
    const first = of.agents[0];
    if (first) first.state = "work";
    await of.load();
    await of.command("hand-off", { pane: "1" });
    expect((await of.view<Shown>(CALLS.state)).ask?.from).toBe("1");

    const { run } = await of.view<{ run: string }>(CALLS.handOff, {
      from: "1",
      to: { kind: "pane", pane: "2" },
      gate: "review",
      comment: "Keep the old endpoint working.",
    });
    await of.settle();
    expect(of.sent).toHaveLength(0);

    await of.stands("1", "done");
    expect(of.sent).toHaveLength(1);
    expect(of.sent[0]?.text).toContain("The handoff note is not there yet.");

    await of.stands("1", "work");
    of.files.set(noteOf(run, "from"), "what I did");
    await of.stands("1", "done");
    const shown = await of.view<Shown>(CALLS.state);
    expect(shown.runs[0]?.steps.map((one) => one.state)).toEqual(["done", "review"]);
    expect(shown.ask).toBeUndefined();
  });
});

describe("the command line", () => {
  it("lists, runs and says how runs stand", async () => {
    const of = world();
    await of.load();
    await of.view(CALLS.save, { pipeline: { id: "p", name: "nightly", steps: [step("a", "1")] } });
    expect(await of.command("cli-pipeline", { argv: ["list"] })).toMatchObject({ code: 0, out: "nightly  (1 steps)\n" });
    const ran = await of.command<{ code: number; out: string }>("cli-pipeline", { argv: ["run", "nightly"] });
    expect(ran.code).toBe(0);
    await of.settle();
    const status = await of.command<{ out: string }>("cli-pipeline", { argv: ["status"] });
    expect(status.out).toContain("nightly: running");
    expect(await of.command("cli-pipeline", { argv: ["run", "nope"] })).toMatchObject({ code: 2 });
    expect(await of.command("cli-pipeline", { argv: ["stop", ran.out.trim()] })).toMatchObject({ code: 0 });
    expect((await of.command<{ out: string }>("cli-pipeline", { argv: ["status"] })).out).toContain("nightly: stopped");
  });
});
