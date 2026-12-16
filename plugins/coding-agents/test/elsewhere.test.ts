// An agent in a terminal on another machine: told of with its machine. Over SSH or on a
// server it is never shown as a chat, started or run in a folder of this machine in its
// place; in a distribution of WSL it runs there, in that distribution's folder.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { askedElsewhere, cannotRunThere, elsewhereOf, namedWith, programOfLine, runsIn } from "../src/host/services.ts";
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
const UBUNTU = { machine: "wsl:Ubuntu", label: "Ubuntu", kind: "wsl", folder: "/home/me/proj" };

/** A terminal that runs Claude Code, here or on devbox. */
interface Session {
  session: string;
  pane: string;
  program: string;
  exited: boolean;
  cwd?: string;
  place?: typeof DEVBOX;
}

/** A report of a session, as Lume sends it. */
interface Report {
  session: string;
  pane?: string;
  kind: string;
  details: unknown;
}

interface Fake {
  sessions: Session[];
  /** What the layout was asked to do, and what the user was asked. */
  readonly layout: { type: string }[];
  readonly confirms: string[];
  readonly opened: unknown[];
  /** The terminals that were opened, as Lume was asked for them. */
  readonly spawned: Record<string, unknown>[];
  /** The things put in panes' headers, as `<pane> <name>`. */
  readonly headers: Set<string>;
  /** The programs looked for, as `<machine> <program>`, and those that are there. */
  readonly looked: string[];
  there: (program: string, machine: string | undefined) => boolean;
  report(report: Report): void;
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
  let onReport: (report: Report) => void = () => {};
  const fake: Fake = {
    sessions,
    layout: [],
    confirms: [],
    opened: [],
    spawned: [],
    headers: new Set(),
    looked: [],
    there: () => true,
    report: (report) => onReport(report),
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
    workspace: { current: async () => ({ name: "proj", root: "C:\\code\\proj" }), list: async () => [] },
    sessions: {
      list: async () => fake.sessions,
      spawn: async (_session: unknown, options: Record<string, unknown>) => {
        fake.spawned.push(options);
        return { session: "s9", pane: "t9" };
      },
      onEvent: (handler: (report: Report) => void) => {
        onReport = handler;
        return { dispose: () => {} };
      },
    },
    status: {
      set: async (name: string, _value: unknown, pane: string) => {
        fake.headers.add(`${pane} ${name}`);
      },
      clear: async (name: string, pane: string) => {
        fake.headers.delete(`${pane} ${name}`);
      },
    },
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
        return intent.type === "split" || intent.type === "replace" ? { created: { pane: "made" } } : {};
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
      // A program that is there says it is version 1.
      run: async (program: string, _args: string[], options: { machine?: string } = {}) => {
        fake.looked.push(`${options.machine ?? "here"} ${program}`);
        if (!fake.there(program, options.machine)) throw new LumeError("not_found", `no ${program}`);
        return { stdout: "1.0.0\n", stderr: "", code: 0, timedOut: false, truncated: false };
      },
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

  it("lets an agent run here and in WSL, and nowhere else", () => {
    expect(runsIn(undefined)).toBe(true);
    expect(runsIn(UBUNTU)).toBe(true);
    expect(runsIn(DEVBOX)).toBe(false);
    expect(runsIn({ machine: "rex:a" })).toBe(false);
  });

  it("takes the program a command line runs", () => {
    expect(programOfLine("claude")).toBe("claude");
    expect(programOfLine("  claude --resume abc")).toBe("claude");
    expect(programOfLine("ANTHROPIC_MODEL=x FOO=1 claude")).toBe("claude");
    expect(programOfLine("exec env ~/.local/bin/claude -c")).toBe("claude");
    expect(programOfLine("'/usr/bin/codex' exec")).toBe("codex");
    expect(programOfLine("C:\\tools\\gemini.exe")).toBe("gemini.exe");
    expect(programOfLine("   ")).toBeUndefined();
    expect(programOfLine("FOO=1")).toBeUndefined();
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

describe("an agent in a distribution of WSL", () => {
  beforeEach(() => {
    // The terminal runs `wsl.exe`, whatever runs inside it: its shell says what that is.
    fake.sessions.push({ session: "s3", pane: "wsl", program: "wsl", exited: false, place: UBUNTU });
  });

  const said = (command: string) =>
    fake.report({ session: "s3", pane: "wsl", kind: "command_started", details: { command } });

  it("is known by what its shell says it runs, with its distribution", async () => {
    await start();
    const before = (await fake.service("list")) as { pane: string }[];
    expect(before.some((one) => one.pane === "wsl")).toBe(false);
    said("CLAUDE_CONFIG_DIR=~/.c claude --resume");
    const listed = (await fake.service("list")) as { pane: string; program: string; agent?: string; place?: unknown }[];
    expect(listed.find((one) => one.pane === "wsl")).toMatchObject({
      program: "claude",
      agent: "claude",
      place: { machine: "wsl:Ubuntu", label: "Ubuntu", folder: "/home/me/proj" },
    });
    // Once the command ends, the terminal runs no agent any more.
    fake.report({ session: "s3", pane: "wsl", kind: "command_finished", details: { exit: 0 } });
    const after = (await fake.service("list")) as { pane: string }[];
    expect(after.some((one) => one.pane === "wsl")).toBe(false);
  });

  it("offers its chat only where the program the chat talks to is in that distribution", async () => {
    fake.there = (program, machine) => machine === undefined || program === "claude";
    await start();
    said("claude");
    await settle(80);
    expect(fake.headers.has("wsl agent-settings")).toBe(true);
    expect(fake.headers.has("wsl view")).toBe(false);
    expect(fake.looked).toContain("wsl:Ubuntu claude-agent-acp");
    // Here it is there: the terminal on this machine has the switch.
    expect(fake.headers.has("here view")).toBe(true);
  });

  it("becomes a chat whose agent runs in the distribution, in the terminal's folder there", async () => {
    await start();
    said("claude");
    await fake.command("to-ui", { pane: "wsl" });
    expect(fake.confirms).toEqual(["Show Claude Code as a chat?"]);
    // The chat takes the terminal's place, without a split that would change its size.
    const replaced = fake.layout.find((one) => one.type === "replace") as unknown as {
      pane: string;
      content: { state: { cwd: string; machine: string } };
    };
    expect(replaced.pane).toBe("wsl");
    expect(replaced.content.state).toMatchObject({ cwd: "/home/me/proj", machine: "wsl:Ubuntu" });
    expect(fake.layout.filter((one) => one.type === "split" || one.type === "swap" || one.type === "close")).toEqual([]);
  });

  it("has a new chat started in a folder of the distribution, with it", async () => {
    await start();
    await fake.service("start", { cwd: "/home/me/proj", machine: "wsl:Ubuntu", label: "Ubuntu" });
    const [, options] = fake.opened[0] as [string, { state: { cwd: string; machine: string } }];
    expect(options.state).toMatchObject({ cwd: "/home/me/proj", machine: "wsl:Ubuntu" });
  });
});

describe("a new session in a folder of another machine", () => {
  const PROJ = { cwd: "/home/me/proj", machine: "wsl:Ubuntu", label: "Ubuntu" };

  it("can be Claude Code in a terminal alone where only its own program is in the distribution", async () => {
    fake.there = (program, machine) => machine === undefined || program === "claude";
    await start();
    expect(await fake.service("starts", PROJ)).toEqual({
      starts: [{ agent: "claude", label: "Claude Code", form: "terminal", icon: expect.stringMatching(/^<svg[\s>]/) }],
    });
    // Every program was looked for in the distribution, and none on this machine.
    expect(fake.looked.length).toBeGreaterThan(1);
    expect(fake.looked.every((one) => one.startsWith("wsl:Ubuntu "))).toBe(true);
  });

  it("can be Claude Code as a chat too, once what speaks for it is there", async () => {
    fake.there = (program, machine) => machine === undefined || program.startsWith("claude");
    await start();
    const { starts } = (await fake.service("starts", PROJ)) as { starts: { icon?: string }[] };
    expect(starts).toMatchObject([
      { agent: "claude", label: "Claude Code", form: "chat" },
      { agent: "claude", label: "Claude Code", form: "terminal" },
    ]);
    // Both are drawn with Claude Code's own mark.
    expect(new Set(starts.map((one) => one.icon)).size).toBe(1);
  });

  it("can be nothing over SSH, and nothing is looked for there", async () => {
    await start();
    expect(await fake.service("starts", { cwd: "/home/me/proj", machine: "ssh:devbox", label: "devbox" })).toEqual({ starts: [] });
    expect(fake.looked).toEqual([]);
  });

  it("opens in a terminal in the distribution's folder when one is asked for, with no chat", async () => {
    fake.there = (program, machine) => machine === undefined || program === "claude";
    await start();
    expect(await fake.service("start", { ...PROJ, agent: "claude", form: "terminal" })).toEqual({ pane: "t9" });
    expect(fake.spawned).toHaveLength(1);
    expect(fake.spawned[0]).toMatchObject({ program: "claude", cwd: "/home/me/proj", machine: "wsl:Ubuntu", place: "tab" });
    expect(fake.opened).toEqual([]);
  });

  it("is never a terminal told some text, nor shown in a form there is none of", async () => {
    await start();
    await expect(fake.service("start", { ...PROJ, agent: "claude", form: "terminal", text: "Fix it." })).rejects.toMatchObject({
      code: "invalid",
    });
    await expect(fake.service("start", { ...PROJ, agent: "claude", form: "sideways" })).rejects.toMatchObject({ code: "invalid" });
    expect(fake.spawned).toEqual([]);
  });

  it("is still never a chat where nothing speaks for its agent there", async () => {
    fake.there = (program, machine) => machine === undefined || program === "claude";
    await start();
    await expect(fake.service("start", PROJ)).rejects.toMatchObject({ code: ERRORS.notInstalled });
    expect(fake.opened).toEqual([]);
  });
});
