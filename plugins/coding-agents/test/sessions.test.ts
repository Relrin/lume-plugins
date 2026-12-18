// The agent sessions other plugins list, with how each stands, and the event that says
// they changed.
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
  cwd?: string;
  status?: { state: string; since: number };
}

interface Told {
  key: string;
  kind: string;
  session?: string;
  state: string;
  since: number;
  label: string;
}

interface Fake {
  sessions: Session[];
  readonly notified: { event: string; data: unknown }[];
  readonly opened: unknown[];
  report(kind: string, session: string): void;
  focus(pane: string | null): void;
  service(name: string, args?: unknown): Promise<unknown>;
}

function installLume(sessions: Session[]): Fake {
  const services = new Map<string, (args: unknown) => unknown>();
  let onReport: (report: { kind: string; session: string; details: unknown }) => void = () => {};
  let onFocus: (focus: { pane: string } | null) => void = () => {};
  const fake: Fake = {
    sessions,
    notified: [],
    opened: [],
    report: (kind, session) => onReport({ kind, session, details: null }),
    focus: (pane) => onFocus(pane === null ? null : { pane }),
    service: async (name, args = null) => services.get(name)?.(args),
  };
  const named: Record<string, Record<string, unknown>> = {
    timers: {
      setTimeout: (run: () => void, ms = 0) => setTimeout(run, Math.min(ms, 20)) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
    },
    kv: { get: async () => null },
    settings: { get: async () => null },
    fs: {
      read: async () => {
        throw new LumeError("not_found", "nothing was kept");
      },
      list: async () => [],
    },
    workspace: { current: async () => ({ name: "proj", root: "C:\\code\\proj" }), list: async () => [] },
    sessions: {
      list: async () => fake.sessions,
      onEvent: (listener: typeof onReport) => {
        onReport = listener;
      },
    },
    panes: {
      focused: async () => null,
      onFocus: (listener: typeof onFocus) => {
        onFocus = listener;
      },
    },
    views: { instances: async () => [] },
    services: {
      export: (name: string, run: (args: unknown) => unknown) => {
        services.set(name, run);
      },
      notify: async (event: string, data: unknown) => {
        fake.notified.push({ event, data });
      },
    },
    layout: { apply: async () => ({}) },
    ui: {
      openView: async (...args: unknown[]) => {
        fake.opened.push(args);
        return { pane: "p9", instance: "v9" };
      },
    },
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

async function told(): Promise<Told[]> {
  return (await fake.service("sessions")) as Told[];
}

beforeEach(() => {
  fake = installLume([
    { session: "s1", pane: "p1", program: "claude", exited: false, cwd: "C:\\code\\proj" },
    { session: "s2", pane: "p2", program: "pwsh", exited: false },
  ]);
});

afterEach(() => settle(40));

describe("an agent in a terminal", () => {
  it("is listed by its session, idle while its program says nothing", async () => {
    await start();
    const [one, ...others] = await told();
    expect(others).toEqual([]);
    expect(one).toMatchObject({ key: "term:s1", kind: "terminal", session: "s1", label: "Claude Code", state: "idle" });
  });

  it("stands as its program says, since the time it says", async () => {
    await start();
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "working", since: 1234 } };
    expect((await told())[0]).toMatchObject({ state: "work", since: 1234 });
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "blocked", since: 2345 } };
    expect((await told())[0]).toMatchObject({ state: "wait", since: 2345 });
  });

  it("waits after its bell until its pane is looked at, then is idle", async () => {
    await start();
    fake.report("bell", "s1");
    expect((await told())[0]?.state).toBe("wait");
    fake.focus("p1");
    expect((await told())[0]?.state).toBe("idle");
  });

  it("is done when its program says so, looked at or not, until it works again", async () => {
    await start();
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "done", since: Date.now() } };
    expect((await told())[0]?.state).toBe("done");
    await settle(2);
    fake.focus("p2");
    fake.focus("p1");
    expect((await told())[0]?.state).toBe("done");
    fake.sessions[0] = { ...fake.sessions[0]!, status: { state: "working", since: Date.now() } };
    expect((await told())[0]?.state).toBe("work");
  });
});

describe("other plugins are told", () => {
  it("once for changes that come together, and only when something changed", async () => {
    await start();
    // What is there at first is one change.
    fake.report("program_status", "s1");
    await settle(60);
    const first = fake.notified.length;
    expect(first).toBeLessThanOrEqual(1);
    fake.report("bell", "s1");
    fake.report("bell", "s1");
    fake.report("program_status", "s1");
    await settle(60);
    expect(fake.notified.length).toBe(first + 1);
    expect(fake.notified.at(-1)).toMatchObject({ event: "sessions", data: { revision: expect.any(Number) } });
    // Nothing changed: nobody is told.
    fake.report("title", "s1");
    await settle(60);
    expect(fake.notified.length).toBe(first + 1);
  });
});

describe("a new session", () => {
  it("opens without text, with nothing to say in it, and is sent at once", async () => {
    await start();
    const started = (await fake.service("start", { agent: "claude", cwd: "C:\\code\\proj" }).catch((error: unknown) => error)) as {
      ticket?: string;
      code?: string;
    };
    // Claude Code's chat program is taken to be there (every program answers as version 1).
    expect(started.ticket).toEqual(expect.any(String));
    const [, options] = fake.opened[0] as [string, { state: Record<string, unknown> }];
    expect(options.state["kick"]).toBeUndefined();
    expect(await fake.service("outcome", { ticket: started.ticket })).toMatchObject({ state: "sent" });
  });
});
