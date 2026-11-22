import { describe, expect, it } from "vitest";

import {
  agentsOf,
  agentState,
  BUILT_IN,
  cleanConfig,
  cleanProfile,
  resolve,
  usesFor,
  withFile,
  withoutFile,
} from "../src/host/agents.ts";
import { CATALOGUE, catalogueOf, modeFromWord, pictureOf, PROVIDERS } from "../src/host/catalogue.ts";
import { batchSafe, chatLaunch, chatSettings, onWindows, profileLists, skippedNote, terminalLaunch } from "../src/host/launch.ts";
import { type AgentDef, EMPTY_CONFIG, type Profile } from "../src/shared.ts";

const agent = (id: string): AgentDef => BUILT_IN.find((one) => one.id === id)!;

describe("what is kept of a configuration from before profiles named a provider and jobs", () => {
  it("moves the default profile to the job of new sessions, for the user and for a workspace", () => {
    const config = cleanConfig({
      profiles: [{ id: "review", name: "Review", agent: "claude" }],
      defaults: { agent: "pi", profile: "review", view: "ui" },
      workspaces: { "d:/code/acme": { defaults: { profile: "review" } } },
    });
    expect(config.uses).toEqual({ sessions: "review" });
    expect(config.defaults).toEqual({ agent: "pi", view: "ui" });
    expect(config.workspaces["d:/code/acme"]).toEqual({ uses: { sessions: "review" } });
  });

  it("leaves a job that is set as it is", () => {
    const config = cleanConfig({ defaults: { profile: "old" }, uses: { sessions: "new", review: "deep", nothing: "x" } });
    expect(config.uses).toEqual({ sessions: "new", review: "deep" });
  });

  it("reads a mode kept in the agent's own word, and drops one it does not know", () => {
    expect(cleanProfile({ id: "a", name: "A", agent: "claude", mode: "plan" })?.mode).toBe("read");
    expect(cleanProfile({ id: "a", name: "A", agent: "claude", mode: "acceptEdits" })?.mode).toBe("auto");
    expect(cleanProfile({ id: "a", name: "A", agent: "claude", mode: "auto" })?.mode).toBe("auto");
    expect(cleanProfile({ id: "a", name: "A", agent: "claude", mode: "whatever" })?.mode).toBeUndefined();
    expect(cleanProfile({ id: "a", name: "A", agent: "mine", mode: "plan" })?.mode).toBeUndefined();
    expect(modeFromWord("gemini", "autoEdit")).toBe("auto");
  });

  it("keeps a profile's provider, model, effort and instructions, the last cut to their limit", () => {
    const profile = cleanProfile({
      id: "deep",
      name: " Deep ",
      agent: "claude",
      provider: "bedrock",
      model: "opus",
      effort: "max",
      mode: "read",
      view: "terminal",
      notes: "x".repeat(5_000),
    });
    expect(profile).toMatchObject({ id: "deep", name: "Deep", provider: "bedrock", model: "opus", effort: "max", mode: "read", view: "terminal" });
    expect(profile?.notes?.length).toBe(4_000);
    expect(cleanProfile({ id: "a", name: "A", agent: "claude", effort: "extreme", provider: "Not One" })).toEqual({ id: "a", name: "A", agent: "claude" });
    expect(cleanProfile({ id: "Bad Id", name: "A", agent: "claude" })).toBeNull();
    expect(cleanProfile({ id: "a", name: "A" })).toBeNull();
  });
});

describe("the profile a kind of work uses", () => {
  const config = cleanConfig({
    agents: { codex: { enabled: false } },
    profiles: [
      { id: "everyday", name: "Everyday", agent: "pi", view: "terminal" },
      { id: "review", name: "Review", agent: "claude", mode: "read" },
      { id: "off-agent", name: "Off", agent: "codex" },
    ],
    defaults: { agent: "gemini" },
    uses: { sessions: "everyday", review: "review", commit: "off-agent" },
    workspaces: {
      "d:/code/acme": { uses: { sessions: "review", review: "" } },
    },
  });

  it("is the one chosen for it, which decides the agent and the view", () => {
    expect(resolve(config, "x", "ui")).toMatchObject({ agent: { id: "pi" }, profile: { id: "everyday" }, view: "terminal" });
    expect(resolve(config, "x", "ui", "review")).toMatchObject({ agent: { id: "claude" }, profile: { id: "review" }, view: "ui" });
  });

  it("is a workspace's own where it chose one, and none where it turned the job off", () => {
    expect(usesFor(config, "d:/code/acme")).toEqual({ sessions: "review", commit: "off-agent" });
    expect(resolve(config, "d:/code/acme", "ui").profile?.id).toBe("review");
    expect(resolve(config, "d:/code/acme", "ui", "review")).toMatchObject({ agent: null, profile: null });
  });

  it("is passed over where its agent is off or not found: new sessions fall back, other jobs are off", () => {
    expect(resolve(config, "x", "ui", "commit")).toMatchObject({ agent: null, profile: null });
    expect(resolve(config, "x", "ui", "pr")).toMatchObject({ agent: null, profile: null });
    const none = resolve(config, "x", "ui", "sessions", (one) => one.id !== "pi");
    expect(none.profile).toBeNull();
    expect(none.agent?.id).toBe("gemini");
    expect(resolve(config, "x", "ui", "review", () => false)).toMatchObject({ agent: null, profile: null });
  });
});

describe("profiles and jobs written in the configuration file", () => {
  const kept = cleanConfig({
    profiles: [
      { id: "review", name: "Mine", agent: "pi" },
      { id: "own", name: "Own", agent: "pi" },
    ],
    uses: { sessions: "own", review: "own" },
  });
  const file = withFile(
    kept,
    {
      review: { agent: "claude", provider: "anthropic", model: "opus", effort: "high", mode: "read", notes: "Be strict." },
      quick: { agent: "pi", name: "Quick one", effort: "fastest" },
      "Bad Name": { agent: "pi" },
      empty: { model: "x" },
      ghost: { agent: "nobody" },
    },
    { review: "review", commit: "nothing", deploy: "own", pr: "" },
  );

  it("are laid over the user's own, the file's winning under the same name", () => {
    const ids = file.config.profiles.map((profile) => `${profile.id}${profile.fromFile ? "*" : ""}`);
    expect(ids).toEqual(["review*", "quick*", "ghost*", "own"]);
    expect(file.config.profiles[0]).toMatchObject({ name: "review", agent: "claude", effort: "high", mode: "read", notes: "Be strict." });
    expect(file.config.profiles[1]).toMatchObject({ name: "Quick one" });
    expect(file.config.uses).toEqual({ sessions: "own", review: "review" });
    expect(file.jobs).toEqual(["review", "pr"]);
  });

  it("say what is wrong with them, and never stop the rest", () => {
    const lines = file.problems.join("\n");
    expect(lines).toContain("profiles.quick.effort");
    expect(lines).toContain("profiles.Bad Name");
    expect(lines).toContain("profiles.empty: it needs an agent");
    expect(lines).toContain("no agent called nobody");
    expect(lines).toContain("jobs.commit");
    expect(lines).toContain("jobs.deploy");
    expect(withFile(kept, "nonsense", null)).toMatchObject({ config: kept, jobs: [], problems: [] });
  });

  it("are not kept a second time with what a view sends back", () => {
    const sent = cleanConfig({ ...file.config, uses: { ...file.config.uses, sessions: "review" } });
    expect(sent.profiles.map((profile) => profile.id)).toEqual(["own"]);
    const next = withoutFile(sent, kept, file.jobs);
    // The job the file names keeps what the user had; the other is what was sent.
    expect(next.uses).toEqual({ sessions: "review", review: "own" });
  });
});

describe("what an agent is started with for a profile", () => {
  const deep: Profile = { id: "deep", name: "Deep", agent: "claude", provider: "bedrock", model: "opus", effort: "max", mode: "read", notes: "Be strict." };

  it("says the profile in the terminal program's own arguments, before going on with a conversation", () => {
    const launch = terminalLaunch(agent("claude"), deep, "0b1e-22", false);
    expect(launch.args).toEqual(["--model", "opus", "--permission-mode", "plan", "--effort", "max", "--resume", "0b1e-22"]);
    expect(launch.env).toEqual({ CLAUDE_CODE_USE_BEDROCK: "1" });
    expect(launch.skipped.map((one) => one.part)).toEqual(["instructions"]);
  });

  it("gives nothing without a profile, and nothing for the agent's own model", () => {
    expect(terminalLaunch(agent("claude"), null, undefined, true)).toEqual({ args: [], env: {}, skipped: [] });
    expect(terminalLaunch(agent("claude"), { ...deep, model: "default", notes: "" }, undefined, false).args).not.toContain("--model");
    expect(terminalLaunch(agent("goose"), null, undefined, false).args).toEqual(["session"]);
  });

  it("leaves out what the agent has no word for, and says so", () => {
    const pi = terminalLaunch(agent("pi"), { id: "p", name: "P", agent: "pi", provider: "openrouter", model: "openrouter/z-ai/glm-5.3", effort: "max", mode: "read" }, undefined, true);
    expect(pi.args).toEqual(["--model", "openrouter/z-ai/glm-5.3", "--thinking", "max"]);
    expect(pi.skipped).toMatchObject([{ part: "mode", value: "Read-only" }]);
    const codex = terminalLaunch(agent("codex"), { id: "c", name: "C", agent: "codex", provider: "azure", mode: "ask" }, undefined, false);
    expect(codex.args).toEqual([]);
    expect(codex.skipped.map((one) => one.part)).toEqual(["provider"]);
    const mine: AgentDef = { id: "mine", label: "Mine", tui: { program: "mine", args: ["-x"] }, acp: null, resume: [] };
    const custom = terminalLaunch(mine, { id: "m", name: "M", agent: "mine", model: "big", effort: "low" }, undefined, false);
    expect(custom.args).toEqual(["-x"]);
    expect(custom.skipped.map((one) => one.part)).toEqual(["model", "effort"]);
    expect(skippedNote(deep, custom.skipped)).toContain("its model (big)");
    expect(skippedNote(deep, [])).toBeUndefined();
  });

  it("drops an argument a batch file cannot be given, with the rest of its flag", () => {
    expect(batchSafe("opus")).toBe(true);
    for (const bad of ["", "two words", 'a"b', "a&b", "a|b", "a<b", "a>b", "a^b", "a%b", "a!b", "a(b", "a)b"]) expect(batchSafe(bad)).toBe(false);
    const odd = { ...deep, model: "opus (latest)" };
    const batch = terminalLaunch(agent("claude"), odd, undefined, true);
    expect(batch.args).toEqual(["--permission-mode", "plan", "--effort", "max"]);
    expect(batch.skipped.map((one) => one.part)).toEqual(["model", "instructions"]);
    // Where the program is no batch file, the argument is given as it is.
    expect(terminalLaunch(agent("claude"), odd, undefined, false).args).toContain("opus (latest)");
    expect(onWindows("D:\\Code\\lume")).toBe(true);
    expect(onWindows("\\\\wsl$\\x")).toBe(true);
    expect(onWindows("/home/me")).toBe(false);
  });

  it("lets the agent's own variables win over the provider's, in a terminal and in a chat", () => {
    const own = { ...agent("claude"), env: { CLAUDE_CODE_USE_BEDROCK: "0", MINE: "1" } };
    expect(terminalLaunch(own, deep, undefined, false).env).toEqual({ CLAUDE_CODE_USE_BEDROCK: "0", MINE: "1" });
    const chat = chatLaunch(own, deep);
    expect(chat.env).toEqual({ CLAUDE_CODE_USE_BEDROCK: "0", MINE: "1" });
    expect(chat.command).toEqual({ program: "claude-agent-acp", args: [] });
    expect(chatLaunch(agent("gemini"), { id: "g", name: "G", agent: "gemini", provider: "vertex" })).toMatchObject({
      command: { program: "gemini", args: ["--acp"] },
      env: { GOOGLE_GENAI_USE_VERTEXAI: "true" },
      skipped: [],
    });
  });

  it("sets on a running agent what it offers, by the first of its words that fits", () => {
    const offered = { models: ["default", "opus"], modes: ["default", "acceptEdits", "plan"], efforts: ["low", "medium", "high", "xhigh"] };
    expect(chatSettings(agent("claude"), deep, offered)).toEqual({ model: "opus", mode: "plan", effort: "xhigh", skipped: [] });
    const less = chatSettings(agent("claude"), { ...deep, model: "gone" }, { models: ["opus"], modes: [], efforts: ["low"] });
    expect(less.model).toBeUndefined();
    expect(less.skipped.map((one) => one.part)).toEqual(["model", "mode", "effort"]);
    // Pi has no modes at all.
    expect(chatSettings(agent("pi"), { id: "p", name: "P", agent: "pi", mode: "ask", effort: "max" }, { models: [], modes: ["low", "high"], efforts: ["low", "high"] })).toMatchObject({
      effort: "high",
      skipped: [{ part: "mode" }],
    });
  });
});

describe("what is known of the agents", () => {
  it("is whether each can be used, from which of its programs were found", () => {
    expect(agentState({ tui: true, acp: true })).toBe("ready");
    expect(agentState({ tui: true, acp: false })).toBe("limited");
    expect(agentState({ tui: false, acp: false })).toBe("missing");
    expect(agentState({ tui: false, acp: true })).toBe("missing");
    expect(agentState({ tui: false, acp: false, unknown: true })).toBe("unknown");
    expect(agentState({ tui: true, acp: false, unknown: true })).toBe("unknown");
  });

  it("names providers that are known, and a picture for every agent", () => {
    for (const known of CATALOGUE) {
      for (const provider of known.providers) expect(PROVIDERS[provider], `${known.id}: ${provider}`).toBeDefined();
      for (const provider of Object.keys(known.apply)) expect(known.providers).toContain(provider);
      expect(known.tile ?? known.image, known.id).toBeDefined();
    }
    expect(pictureOf("claude")).toBe("claude");
    expect(pictureOf("pi")).toBe("pi");
    expect(pictureOf("mine")).toBe("agents");
    expect(pictureOf(undefined)).toBe("agents");
    expect(catalogueOf("mine")).toBeUndefined();
  });

  it("offers a profile the models the agent last offered, or else those known beforehand", () => {
    const agents = agentsOf(EMPTY_CONFIG);
    const fresh = profileLists(agents, {});
    expect(fresh["claude|anthropic"]?.models.map((model) => model.id)).toEqual(["opus", "sonnet", "haiku"]);
    expect(fresh["claude|"]?.models.length).toBe(3);
    expect(fresh["claude|bedrock"]?.models).toEqual([]);
    expect(fresh["claude|"]?.modes).toEqual(["ask", "auto", "read"]);
    expect(fresh["pi|"]?.modes).toEqual([]);
    expect(fresh["pi|"]?.efforts).toEqual(["low", "medium", "high", "max"]);
    const seen = profileLists(agents, {
      "claude|": { at: 5, models: [{ id: "fable", name: "Fable" }], modes: [], efforts: [] },
      "pi|openrouter": {
        at: 7,
        models: [
          { id: "openrouter/a", name: "A" },
          { id: "anthropic/b", name: "B" },
        ],
        modes: [],
        efforts: [],
      },
    });
    expect(seen["claude|anthropic"]).toMatchObject({ models: [{ id: "fable" }], at: 5 });
    expect(seen["claude|bedrock"]?.at).toBeUndefined();
    // Pi names the provider with the model: one list serves every provider.
    expect(seen["pi|anthropic"]?.models.map((model) => model.id)).toEqual(["anthropic/b"]);
    expect(seen["pi|"]?.models.length).toBe(2);
  });
});
