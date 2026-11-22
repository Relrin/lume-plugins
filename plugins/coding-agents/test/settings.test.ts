// What the settings page works out apart from drawing it: names, the text a profile is
// run with from outside, which jobs use a profile, and what a new session comes to.
import { describe, expect, it } from "vitest";

import { cleanConfig, withFile } from "../src/host/agents.ts";
import { type AgentRow, type Config, EMPTY_CONFIG, type Profile, type SettingsSnapshot } from "../src/shared.ts";
import {
  cliOf,
  envOf,
  envProblem,
  groupsOf,
  jobsUsing,
  lookedText,
  nameProblem,
  notApplied,
  outcomeOf,
  readCommand,
  resumeLine,
  slugOf,
  textOf,
  tomlOf,
  withJobs,
  withoutProfile,
} from "../src/view/settings/model.ts";

const review: Profile = {
  id: "code-review",
  name: "Code review",
  agent: "claude",
  provider: "anthropic",
  model: "opus",
  effort: "high",
  mode: "read",
  notes: "Review for correctness.\nPoint to file and line.",
};
const quick: Profile = { id: "quick-fix", name: "Quick fix", agent: "pi" };

function row(id: string, state: AgentRow["state"], label = id): AgentRow {
  const tui = state === "ready" || state === "limited";
  return {
    agent: { id, label, tui: { program: id, args: [] }, acp: { program: `${id}-acp`, args: [] }, resume: [] },
    enabled: true,
    found: { tui, acp: state === "ready", ...(state === "unknown" ? { unknown: true } : {}) },
    state,
    providers: [],
  };
}

function snapshot(config: Config, agents: readonly AgentRow[]): SettingsSnapshot {
  return {
    config,
    agents,
    workspace: { key: "d:/code/lume", name: "lume", root: "D:\\Code\\lume" },
    resolved: { view: "ui" },
    fallbackView: "ui",
    providers: {},
    lists: { "claude|anthropic": { models: [{ id: "opus", name: "Claude Opus" }], efforts: ["high"], modes: ["read"] } },
    fileJobs: [],
    problems: [],
  };
}

describe("a profile's name", () => {
  it("becomes an id that is not taken", () => {
    expect(slugOf("Code review", [])).toBe("code-review");
    expect(slugOf("Code review!", ["code-review"])).toBe("code-review-2");
    expect(slugOf("  ", [])).toBe("profile");
    expect(slugOf("x".repeat(29) + " y", [])).toBe("x".repeat(29));
  });

  it("is needed, and is no other profile's", () => {
    expect(nameProblem("  ", [review], null)).toBe("Give the profile a name");
    expect(nameProblem("code REVIEW", [review], null)).toBe("There's already a profile called “Code review”");
    expect(nameProblem("Code review", [review], "code-review")).toBeNull();
    expect(nameProblem("Overnight refactor", [review], null)).toBeNull();
  });
});

describe("what an agent is run with", () => {
  it("is a program by its name alone", () => {
    expect(readCommand("claude --verbose", false)).toEqual({
      command: { program: "claude", args: ["--verbose"] },
      problem: null,
    });
    expect(readCommand("C:\\bin\\claude.exe", false).problem).toContain("not a program's name");
    expect(readCommand("", false).problem).toBe("Name the program to run");
    expect(readCommand("  ", true)).toEqual({ command: null, problem: null });
  });

  it("has variables with plain names, each once", () => {
    expect(envProblem("ANTHROPIC_MODEL", [])).toBeNull();
    expect(envProblem("2FAST", [])).not.toBeNull();
    expect(envProblem("A-B", [])).not.toBeNull();
    expect(envProblem("", [])).toBe("Name the variable");
    expect(envProblem("HOME", ["HOME"])).toBe("HOME is set twice");
    expect(
      envOf([
        ["A", "1"],
        ["bad name", "2"],
        ["A", "3"],
        ["B", ""],
      ]),
    ).toEqual({ A: "1", B: "" });
  });

  it("shows resume arguments as one line", () => {
    expect(resumeLine(["--resume", "{session}"])).toBe("--resume {session}");
    expect(resumeLine([])).toBe("");
  });
});

describe("a profile run from outside", () => {
  it("is a command with its id", () => {
    expect(textOf(cliOf(review))).toContain('lume agent run --profile code-review "Review the last 3 commits"');
  });

  it("is a table of config.toml that reads back as the same profile", () => {
    const text = textOf(tomlOf("addons.coding-agents", review));
    expect(text).toBe(
      [
        '[plugins."addons.coding-agents".profiles.code-review]',
        'name     = "Code review"',
        'agent    = "claude"',
        'provider = "anthropic"',
        'model    = "opus"',
        'effort   = "high"',
        'mode     = "read"',
        'notes    = """',
        'Review for correctness.',
        'Point to file and line."""',
        "",
      ].join("\n"),
    );
    // As the file's reader would hand it over.
    const table = {
      name: "Code review",
      agent: "claude",
      provider: "anthropic",
      model: "opus",
      effort: "high",
      mode: "read",
      notes: review.notes,
    };
    const merged = withFile(EMPTY_CONFIG, { "code-review": table }, {});
    expect(merged.problems).toEqual([]);
    expect(merged.config.profiles).toEqual([{ ...review, fromFile: true }]);
  });

  it("leaves out what the profile does not say, and escapes what it does", () => {
    const text = textOf(tomlOf("my.install", { id: "q", name: 'Say "hi"', agent: "pi" }));
    expect(text).toBe('[plugins."my.install".profiles.q]\nname  = "Say \\"hi\\""\nagent = "pi"\n');
  });
});

describe("the jobs a profile is used for", () => {
  it("are those that name it", () => {
    expect(jobsUsing({ review: "code-review", pr: "code-review", commit: "quick-fix" }, "code-review")).toEqual([
      "review",
      "pr",
    ]);
  });

  it("are taken and let go of together", () => {
    const uses = { review: "code-review", commit: "quick-fix", pr: "code-review" };
    expect(withJobs(uses, "code-review", ["review", "commit"])).toEqual({ review: "code-review", commit: "code-review" });
    // A job the file decides stays as the file has it.
    expect(withJobs(uses, "quick-fix", ["review", "pr"], ["review"])).toEqual({ review: "code-review", pr: "quick-fix" });
  });

  it("let go of a profile that is deleted, in every workspace", () => {
    const config = cleanConfig({
      ...EMPTY_CONFIG,
      profiles: [review, quick],
      uses: { review: "code-review", commit: "quick-fix" },
      workspaces: { "d:/code/lume": { uses: { pr: "code-review", sessions: "quick-fix" } } },
    });
    const next = withoutProfile(config, "code-review");
    expect(next.profiles.map((one) => one.id)).toEqual(["quick-fix"]);
    expect(next.uses).toEqual({ commit: "quick-fix" });
    expect(next.workspaces["d:/code/lume"]?.uses).toEqual({ sessions: "quick-fix" });
    // What is kept to give it back is the whole configuration as it was.
    expect(config.uses).toEqual({ review: "code-review", commit: "quick-fix" });
  });
});

describe("the agents", () => {
  const rows = [row("claude", "ready"), row("pi", "limited"), row("codex", "missing"), row("goose", "unknown")];

  it("are grouped by what can be done with them", () => {
    const groups = groupsOf(rows);
    expect(groups.ready.map((one) => one.agent.id)).toEqual(["claude"]);
    expect(groups.limited.map((one) => one.agent.id)).toEqual(["pi"]);
    expect(groups.missing.map((one) => one.agent.id)).toEqual(["codex"]);
    expect(groups.unknown.map((one) => one.agent.id)).toEqual(["goose"]);
  });

  it("are looked for again, and what changed is said", () => {
    expect(lookedText(rows, rows)).toBe("Checked 4 agents · nothing changed");
    const after = [row("claude", "limited", "Claude Code"), ...rows.slice(1)];
    expect(lookedText(rows, after)).toBe("Checked 4 agents · Claude Code is terminal only");
  });
});

describe("what a new session comes to", () => {
  const rows = [row("claude", "ready"), row("pi", "limited")];

  it("is the first agent found, where nothing is chosen", () => {
    const found = outcomeOf(snapshot(EMPTY_CONFIG, rows), "user");
    expect(found.agent?.agent.id).toBe("claude");
    expect(found.profile).toBeNull();
    expect(found.view).toBe("ui");
  });

  it("is the profile's agent and model", () => {
    const config = cleanConfig({ ...EMPTY_CONFIG, profiles: [review], uses: { sessions: "code-review" } });
    const found = outcomeOf(snapshot(config, rows), "user");
    expect(found.profile?.id).toBe("code-review");
    expect(found.model).toBe("Claude Opus");
  });

  it("is a terminal for an agent that is found as one only", () => {
    const config = cleanConfig({ ...EMPTY_CONFIG, defaults: { agent: "pi", view: "ui" } });
    expect(outcomeOf(snapshot(config, rows), "user").view).toBe("terminal");
  });

  it("follows the workspace's own choices only in the workspace", () => {
    const config = cleanConfig({
      ...EMPTY_CONFIG,
      profiles: [review, quick],
      uses: { sessions: "code-review" },
      workspaces: { "d:/code/lume": { uses: { sessions: "quick-fix" }, defaults: { view: "terminal" } } },
    });
    const made = snapshot(config, rows);
    expect(outcomeOf(made, "user").profile?.id).toBe("code-review");
    const here = outcomeOf(made, "workspace");
    expect(here.profile?.id).toBe("quick-fix");
    expect(here.view).toBe("terminal");
  });
});

describe("what an agent has no setting for", () => {
  it("is marked as not applied", () => {
    expect(notApplied({ effort: "max", mode: "read" }, { efforts: ["high"], modes: ["read"] })).toEqual({
      effort: true,
      mode: false,
    });
    expect(notApplied({}, undefined)).toEqual({ effort: false, mode: false });
    expect(notApplied({ mode: "auto" }, undefined)).toEqual({ effort: false, mode: true });
  });
});
