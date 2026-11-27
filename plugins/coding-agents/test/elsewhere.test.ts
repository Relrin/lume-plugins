// An agent in a terminal on another machine: told of with its machine, and never shown
// as a chat, started or run in a folder of this machine in its place.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askedElsewhere, cannotRunThere, elsewhereOf, namedWith } from "../src/host/services.ts";
import { ERRORS } from "../src/shared.ts";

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

const DEVBOX = { machine: "ssh:devbox", label: "devbox", kind: "ssh", folder: "/home/me/proj" };

/** A terminal that runs Claude Code, here or on devbox. */
interface Session {
  session: string;
  pane: string;
  program: string;
  exited: boolean;
  cwd?: string;
  place?: typeof DEVBOX;
}

interface Fake {
  sessions: Session[];
  /** What the layout was asked to do, and what the user was asked. */
  readonly layout: { type: string }[];
  readonly confirms: string[];
  readonly opened: unknown[];
  service(name: string, args?: unknown): Promise<unknown>;
  command(name: string, args?: unknown): Promise<unknown>;
}

/**
 * Enough of `lume` for the plugin's code to start and to answer: whatever it asks that
 * is not named here does nothing and gives nothing.
 */
function installLume(sessions: Session[]): Fake {
  const services = new Map<string, (args: unknown) => unknown>();
  const commands = new Map<string, (args: unknown) => unknown>();
  const fake: Fake = {
    sessions,
    layout: [],
    confirms: [],
    opened: [],
    service: async (name, args = null) => services.get(name)?.(args),
    command: async (name, args = null) => commands.get(name)?.(args),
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
    workspace: { current: async () => ({ name: "proj", root: "C:\\code\\proj" }) },
    sessions: { list: async () => fake.sessions },
    views: { instances: async () => [] },
    services: {
      export: (name: string, run: (args: unknown) => unknown) => {
        services.set(name, run);
      },
    },
    commands: {
      register: (name: string, run: (args: unknown) => unknown) => {
        commands.set(name, run);
      },
    },
    layout: {
      apply: async (intent: { type: string }) => {
        fake.layout.push(intent);
        return {};
      },
    },
    ui: {
      confirm: async (title: string) => {
        fake.confirms.push(title);
        return true;
      },
      openView: async (...args: unknown[]) => {
        fake.opened.push(args);
        return { pane: "p9", instance: "v9" };
      },
    },
    process: {
      // Every program is there and says it is version 1.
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

beforeEach(() => {
  fake = installLume([
    { session: "s1", pane: "here", program: "claude", exited: false, cwd: "C:\\code\\proj" },
    { session: "s2", pane: "there", program: "claude", exited: false, place: DEVBOX },
  ]);
});

afterEach(() => settle(40));

describe("where a session is", () => {
  it("reads a machine from what Lume or a caller gives", () => {
    expect(elsewhereOf(DEVBOX)).toEqual({ machine: "ssh:devbox", label: "devbox", folder: "/home/me/proj" });
    expect(elsewhereOf({ machine: "wsl:Ubuntu" })).toEqual({ machine: "wsl:Ubuntu", label: "wsl:Ubuntu" });
    expect(elsewhereOf(undefined)).toBeUndefined();
    expect(askedElsewhere({ cwd: "/srv", machine: "rex:a", label: "a" })).toEqual({ machine: "rex:a", label: "a" });
    expect(askedElsewhere({ cwd: "C:\\code" })).toBeUndefined();
    expect(namedWith("Claude Code", elsewhereOf(DEVBOX))).toBe("Claude Code on devbox");
    expect(namedWith("Claude Code", undefined)).toBe("Claude Code");
    expect(() => cannotRunThere("The agent", { machine: "ssh:devbox", label: "devbox" })).toThrow(
      /cannot run on devbox/,
    );
  });
});

describe("an agent in a terminal on another machine", () => {
  it("is told of with its machine, and with no folder of this machine", async () => {
    await start();
    const told = (await fake.service("targets")) as {
      sessions: { pane: string; label: string; cwd?: string; place?: unknown }[];
    };
    const here = told.sessions.find((one) => one.pane === "here");
    const there = told.sessions.find((one) => one.pane === "there");
    expect(here).toMatchObject({ label: "Claude Code", cwd: "C:\\code\\proj" });
    expect(here?.place).toBeUndefined();
    expect(there).toMatchObject({
      label: "Claude Code on devbox",
      place: { machine: "ssh:devbox", label: "devbox", folder: "/home/me/proj" },
    });
    expect(there?.cwd).toBeUndefined();
    const listed = (await fake.service("list")) as { pane: string; place?: unknown }[];
    expect(listed.find((one) => one.pane === "there")?.place).toMatchObject({ machine: "ssh:devbox" });
  });

  it("is not shown as a chat: nothing is asked, opened or closed, and no local folder is used", async () => {
    await start();
    await expect(fake.command("to-ui", { pane: "there" })).rejects.toMatchObject({
      code: ERRORS.elsewhere,
      data: { machine: "ssh:devbox", label: "devbox" },
    });
    await expect(fake.command("show-as", { pane: "there", value: "ui" })).rejects.toMatchObject({
      code: ERRORS.elsewhere,
    });
    expect(fake.confirms).toEqual([]);
    expect(fake.layout.filter((one) => one.type === "split" || one.type === "close" || one.type === "swap")).toEqual([]);
  });

  it("still lets one on this machine be asked about becoming a chat", async () => {
    await start();
    // The user says no, so nothing changes; but the question was asked.
    (globalThis as unknown as { lume: { ui: { confirm: unknown } } }).lume.ui.confirm = async (title: string) => {
      fake.confirms.push(title);
      return false;
    };
    await fake.command("to-ui", { pane: "here" });
    expect(fake.confirms).toEqual(["Show Claude Code as a chat?"]);
  });

  it("has no new chat or run started for a folder of another machine", async () => {
    await start();
    await expect(
      fake.service("start", { text: "Look at this.", cwd: "/home/me/proj", machine: "ssh:devbox", label: "devbox" }),
    ).rejects.toMatchObject({ code: ERRORS.elsewhere });
    await expect(
      fake.service("run", { prompt: "Write a message.", cwd: "/home/me/proj", machine: "ssh:devbox" }),
    ).rejects.toMatchObject({ code: ERRORS.elsewhere });
    expect(fake.opened).toEqual([]);
  });
});
