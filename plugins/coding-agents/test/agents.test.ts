import { describe, expect, it } from "vitest";

import {
  agentsOf,
  BUILT_IN,
  canResume,
  cleanConfig,
  commandLine,
  defaultsFor,
  enabled,
  GRANTED,
  parseCommand,
  plain,
  resolve,
  tuiArgs,
  workspaceKey,
} from "../src/host/agents.ts";
import { type Config, EMPTY_CONFIG } from "../src/shared.ts";

const claude = BUILT_IN.find((agent) => agent.id === "claude")!;

describe("the agents and what the user made of them", () => {
  it("names a program without its folder and ending", () => {
    expect(plain("C:\\Users\\x\\.local\\bin\\Claude.EXE")).toBe("claude");
    expect(plain("/usr/local/bin/pi")).toBe("pi");
    expect(plain("pi.cmd")).toBe("pi");
  });

  it("lists every built-in program among those the manifest lets it run", () => {
    expect(GRANTED).toContain("claude");
    expect(GRANTED).toContain("claude-agent-acp");
    expect(GRANTED).toContain("claude-code-acp");
    expect(GRANTED).toContain("pi-acp");
  });

  it("goes on with a conversation only by an id that is plainly one", () => {
    expect(tuiArgs(claude, "0b1e-22")).toEqual(["--resume", "0b1e-22"]);
    expect(tuiArgs(claude, undefined)).toEqual([]);
    expect(tuiArgs(claude, "x; rm -rf /")).toEqual([]);
    expect(canResume(claude)).toBe(true);
    expect(canResume(BUILT_IN.find((agent) => agent.id === "goose")!)).toBe(false);
  });

  it("reads a command from a line and writes it back", () => {
    expect(parseCommand('gemini --acp "two words"')).toEqual({ program: "gemini", args: ["--acp", "two words"] });
    expect(commandLine({ program: "gemini", args: ["--acp", "two words"] })).toBe('gemini --acp "two words"');
    expect(parseCommand("   ")).toBeNull();
  });

  it("keeps only what a configuration may hold", () => {
    const config = cleanConfig({
      agents: {
        claude: { enabled: false, acp: { program: "my-acp", args: ["--x"] }, tui: { program: "../evil", args: [] } },
        nobody: { enabled: false },
      },
      custom: [
        {
          id: "mine",
          label: "Mine",
          tui: { program: "mine", args: [] },
          acp: { program: "mine", args: ["acp"] },
          resume: ["-r", "{session}"],
        },
        { id: "claude", label: "Shadow", tui: { program: "x", args: [] } },
        { id: "Bad Id", label: "x", tui: { program: "x", args: [] } },
      ],
      profiles: [
        { id: "review", name: "Review", agent: "claude", mode: "plan", view: "ui" },
        { id: "review", name: "Twice", agent: "claude" },
        { id: "noname", agent: "claude" },
      ],
      defaults: { agent: "mine", view: "sideways" },
      workspaces: {
        "d:/code/acme": { defaults: { agent: "claude", view: "terminal" }, enabled: { mine: false } },
        empty: {},
      },
    });
    expect(config.agents).toEqual({ claude: { enabled: false, acp: { program: "my-acp", args: ["--x"] } } });
    expect(config.custom.map((agent) => agent.id)).toEqual(["mine"]);
    expect(config.profiles).toEqual([{ id: "review", name: "Review", agent: "claude", mode: "read", view: "ui" }]);
    expect(config.defaults).toEqual({ agent: "mine" });
    expect(Object.keys(config.workspaces)).toEqual(["d:/code/acme"]);
    expect(cleanConfig(null)).toEqual(EMPTY_CONFIG);
    expect(cleanConfig("nonsense")).toEqual(EMPTY_CONFIG);
  });

  it("applies what the user changed of a built-in agent, and adds theirs", () => {
    const config = cleanConfig({
      agents: { claude: { acp: { program: "my-acp", args: [] } } },
      custom: [{ id: "mine", label: "Mine", tui: { program: "mine", args: [] } }],
    });
    const agents = agentsOf(config);
    expect(agents.find((agent) => agent.id === "claude")?.acp).toEqual({ program: "my-acp", args: [] });
    expect(agents.find((agent) => agent.id === "claude")?.tui).toEqual(claude.tui);
    expect(agents.at(-1)).toMatchObject({ id: "mine", custom: true, acp: null });
  });

  it("keys a workspace by its folder, whatever the slashes and case, or by its name", () => {
    expect(workspaceKey({ name: "acme", root: "D:\\Code\\Acme\\" })).toBe("d:/code/acme");
    expect(workspaceKey({ name: "acme", root: "d:/code/acme" })).toBe("d:/code/acme");
    expect(workspaceKey({ name: "acme", root: null })).toBe("name:acme");
  });

  const config: Config = cleanConfig({
    agents: { codex: { enabled: false } },
    profiles: [
      { id: "review", name: "Review", agent: "claude", mode: "plan", view: "ui" },
      { id: "off", name: "Uses an agent that is off", agent: "codex" },
    ],
    defaults: { agent: "pi", view: "ui" },
    workspaces: {
      "d:/code/acme": { defaults: { profile: "review" } },
      "d:/code/term": { defaults: { view: "terminal" } },
      "d:/code/off": { defaults: { profile: "off" }, enabled: { pi: false } },
      "d:/code/on": { enabled: { codex: true }, defaults: { agent: "codex" } },
    },
  });

  it("lets a workspace set its own defaults over the user's", () => {
    expect(defaultsFor(config, "elsewhere")).toEqual({ agent: "pi", view: "ui" });
    expect(defaultsFor(config, "d:/code/term")).toEqual({ agent: "pi", view: "terminal" });
    expect(resolve(config, "elsewhere", "terminal")).toMatchObject({ agent: { id: "pi" }, profile: null, view: "ui" });
    expect(resolve(config, "d:/code/term", "ui")).toMatchObject({ agent: { id: "pi" }, view: "terminal" });
  });

  it("lets a default profile decide the agent and the view", () => {
    const got = resolve(config, "d:/code/acme", "terminal");
    expect(got.agent?.id).toBe("claude");
    expect(got.profile?.id).toBe("review");
    expect(got.view).toBe("ui");
  });

  it("passes over a default that cannot be used, down to the first agent that can", () => {
    // The profile's agent is off for the user, and the default agent off here.
    const got = resolve(config, "d:/code/off", "ui", "sessions", (agent) => agent.id === "gemini");
    expect(got.profile).toBeNull();
    expect(got.agent?.id).toBe("gemini");
    expect(enabled(config, "d:/code/off", "pi")).toBe(false);
    expect(enabled(config, "elsewhere", "pi")).toBe(true);
  });

  it("lets a workspace turn on an agent the user turned off", () => {
    expect(enabled(config, "elsewhere", "codex")).toBe(false);
    expect(enabled(config, "d:/code/on", "codex")).toBe(true);
    expect(resolve(config, "d:/code/on", "ui").agent?.id).toBe("codex");
  });

  it("uses the setting's view when nothing else names one", () => {
    expect(resolve(EMPTY_CONFIG, "x", "terminal").view).toBe("terminal");
    expect(resolve(EMPTY_CONFIG, "x", "ui").agent?.id).toBe("claude");
  });
});

describe("the variables an agent's programs are given", () => {
  it("are kept for an agent that is built in and for one that was added, and reach the agent", () => {
    const config = cleanConfig({
      agents: { claude: { env: { ANTHROPIC_BASE_URL: "https://example.invalid", "NOT-A-NAME": "x", COUNT: 3 } } },
      custom: [{ id: "mine", tui: { program: "mine", args: [] }, env: { MINE_HOME: "D:/mine" } }],
    });
    expect(config.agents["claude"]?.env).toEqual({ ANTHROPIC_BASE_URL: "https://example.invalid" });
    const agents = agentsOf(config);
    expect(agents.find((agent) => agent.id === "claude")?.env).toEqual({ ANTHROPIC_BASE_URL: "https://example.invalid" });
    expect(agents.find((agent) => agent.id === "mine")?.env).toEqual({ MINE_HOME: "D:/mine" });
    // An agent nobody gave any has none, not an empty set.
    expect(agents.find((agent) => agent.id === "pi")).not.toHaveProperty("env");
    expect(cleanConfig({ agents: { claude: { env: { "1X": "x" } } } }).agents["claude"]).not.toHaveProperty("env");
  });

  it("are no more than thirty-two, each cut to two thousand characters", () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, at) => [`VAR_${at}`, "v".repeat(2_500)]));
    const env = cleanConfig({ agents: { claude: { env: many } } }).agents["claude"]?.env ?? {};
    expect(Object.keys(env)).toHaveLength(32);
    expect(env["VAR_0"]).toHaveLength(2_000);
  });
});
