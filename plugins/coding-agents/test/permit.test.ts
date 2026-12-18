// A permit: the user's word, given once, that sends to some panes need no asking, and
// what a send does with one.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly data: unknown = null,
  ) {
    super(message);
    this.name = "LumeError";
  }
}

interface Session {
  session: string;
  pane: string;
  program: string;
  exited: boolean;
  status?: { state: string; since: number };
}

interface Fake {
  sessions: Session[];
  /** Whether the user says yes when Lume asks about typing without asking. */
  allows: boolean;
  /** What was asked of Lume for typing: the panes, and the words. */
  readonly asked: { panes: string[]; options: unknown }[];
  /** What was typed, with the grant it was typed under, if any. */
  readonly typed: { pane: string; text: string; grant?: string }[];
  readonly revoked: string[];
  readonly kv: Map<string, unknown>;
  service(name: string, args?: unknown): Promise<unknown>;
}

function installLume(sessions: Session[], kv = new Map<string, unknown>()): Fake {
  const services = new Map<string, (args: unknown) => unknown>();
  const fake: Fake = {
    sessions,
    allows: true,
    asked: [],
    typed: [],
    revoked: [],
    kv,
    service: async (name, args = null) => {
      const run = services.get(name);
      if (!run) throw new Error(`no service ${name}`);
      return run(args);
    },
  };
  const named: Record<string, Record<string, unknown>> = {
    timers: {
      setTimeout: (run: () => void, ms = 0) => setTimeout(run, Math.min(ms, 5)) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
    },
    kv: {
      get: async (key: string) => structuredClone(fake.kv.get(key) ?? null),
      set: async (key: string, value: unknown) => void fake.kv.set(key, structuredClone(value)),
    },
    settings: { get: async () => null },
    fs: {
      read: async () => {
        throw new LumeError("not_found", "nothing was kept");
      },
      list: async () => [],
    },
    workspace: { current: async () => ({ name: "proj", root: "C:\\code\\proj" }), list: async () => [] },
    sessions: { list: async () => fake.sessions, onEvent: () => {} },
    panes: {
      focused: async () => null,
      onFocus: () => {},
      grant: async (panes: string[], options: unknown) => {
        fake.asked.push({ panes, options });
        return fake.allows ? `typing-${fake.asked.length}` : null;
      },
      revoke: async (grant: string) => void fake.revoked.push(grant),
      write: async (pane: string, text: string, options?: { grant?: string }) => {
        fake.typed.push({ pane, text, ...(options?.grant ? { grant: options.grant } : {}) });
      },
    },
    views: { instances: async () => [] },
    services: {
      export: (name: string, run: (args: unknown) => unknown) => {
        services.set(name, run);
      },
      notify: async () => {},
    },
    layout: { apply: async () => ({}) },
    process: {
      run: async () => ({ stdout: "1.0.0\n", stderr: "", code: 0, timedOut: false, truncated: false }),
    },
  };
  const quiet = (path: string) =>
    new Proxy(named[path] ?? {}, {
      get: (target, key: string) => (key in target ? target[key] : async () => null),
    });
  (globalThis as { lume?: unknown }).lume = new Proxy(
    {
      LumeError,
      self: { id: "addons.coding-agents", manifestId: "addons.coding-agents", name: "Coding agents", version: "0.0.0-test" },
      log: { info: () => {}, warn: () => {}, error: () => {} },
      onDeactivate: () => {},
    } as Record<string, unknown>,
    { get: (target, key: string) => (key in target ? target[key] : quiet(key)) },
  );
  return fake;
}

function settle(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

let fake: Fake;

async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(5);
}

async function permitted(panes: string[]): Promise<string> {
  const given = (await fake.service("permit", { panes, reason: "Hand work on.", minutes: 30 })) as { permit: string | null };
  expect(given.permit).not.toBeNull();
  return given.permit as string;
}

async function codeOf(run: Promise<unknown>): Promise<string> {
  try {
    await run;
  } catch (error) {
    return (error as LumeError).code;
  }
  return "no error";
}

beforeEach(() => {
  fake = installLume([
    { session: "s1", pane: "p1", program: "claude", exited: false },
    { session: "s2", pane: "p2", program: "pwsh", exited: false },
    { session: "s3", pane: "p3", program: "codex", exited: false },
  ]);
});

afterEach(() => settle(40));

describe("a permit", () => {
  it("has Lume ask once about the terminals it names, with the reason and the time", async () => {
    await start();
    await permitted(["p1", "p3"]);
    expect(fake.asked).toEqual([{ panes: ["p1", "p3"], options: { reason: "Hand work on.", minutes: 30 } }]);
  });

  it("is not given when the user says no", async () => {
    await start();
    fake.allows = false;
    expect(await fake.service("permit", { panes: ["p1"] })).toEqual({ permit: null });
  });

  it("is refused for a pane that runs no agent, so that nothing is typed into a shell", async () => {
    await start();
    expect(await codeOf(fake.service("permit", { panes: ["p1", "p2"] }))).toBe("agents.not-running");
    expect(fake.asked).toEqual([]);
  });

  it("outlasts the code being stopped, and ends when it is ended", async () => {
    await start();
    const permit = await permitted(["p1"]);
    const kept = fake.kv;
    fake = installLume(fake.sessions, kept);
    await start();
    await fake.service("send", { pane: "p1", text: "go on", permit });
    await settle(30);
    expect(fake.typed.map((one) => one.grant)).toEqual(["typing-1", "typing-1"]);
    await fake.service("permit.end", { permit });
    expect(fake.revoked).toEqual(["typing-1"]);
    expect(await codeOf(fake.service("send", { pane: "p1", text: "again", permit }))).toBe("denied");
  });
});

describe("a send with a permit", () => {
  it("pastes the text and then presses Enter, both under the grant and neither asked about", async () => {
    await start();
    const permit = await permitted(["p1"]);
    const sent = (await fake.service("send", { pane: "p1", text: "read the note", permit })) as { ticket: string };
    await settle(30);
    expect(fake.typed).toEqual([
      { pane: "p1", text: "\x1b[200~read the note\x1b[201~", grant: "typing-1" },
      { pane: "p1", text: "\r", grant: "typing-1" },
    ]);
    expect(await fake.service("outcome", { ticket: sent.ticket })).toMatchObject({ state: "sent" });
  });

  it("is refused for a pane the permit does not name", async () => {
    await start();
    const permit = await permitted(["p1"]);
    expect(await codeOf(fake.service("send", { pane: "p3", text: "hello", permit }))).toBe("denied");
    expect(fake.typed).toEqual([]);
  });

  it("is not typed over an agent at work, nor given as the answer to one that waits on the user", async () => {
    await start();
    const permit = await permitted(["p1"]);
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "working", since: 1 } };
    expect(await codeOf(fake.service("send", { pane: "p1", text: "hello", permit }))).toBe("agents.busy");
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "blocked", since: 2 } };
    expect(await codeOf(fake.service("send", { pane: "p1", text: "hello", permit }))).toBe("agents.blocked");
    expect(fake.typed).toEqual([]);
  });
});

describe("a send without a permit", () => {
  it("is typed as one piece, which Lume asks about once", async () => {
    await start();
    await fake.service("send", { pane: "p1", text: "hello" });
    await settle(10);
    expect(fake.typed).toEqual([{ pane: "p1", text: "\x1b[200~hello\x1b[201~\r" }]);
  });
});
