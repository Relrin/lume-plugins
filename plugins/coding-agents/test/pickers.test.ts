// The message box's pickers, where they decide something: the rows of the model picker
// and how the keyboard moves through them, and how a mode of an agent is drawn.
import { describe, expect, it } from "vitest";

import { modeKind } from "../src/host/catalogue.ts";
import type { Model } from "../src/shared.ts";
import { depthOf, grouped, marked, matching, moved, providerOf, rowsOf, type Row, sharedPrefix } from "../src/view/chat/pickers/models.ts";

const few: Model[] = [
  { id: "default", name: "Default" },
  { id: "opus", name: "Opus" },
  { id: "sonnet", name: "Sonnet" },
];

const many: Model[] = [
  { id: "anthropic/claude-opus", name: "Claude Opus" },
  { id: "anthropic/claude-sonnet", name: "Claude Sonnet" },
  { id: "openai/gpt-5", name: "GPT-5" },
  { id: "openai/gpt-5-mini", name: "GPT-5 mini" },
  { id: "openai/o4", name: "o4" },
  { id: "ollama/qwen-coder", name: "Qwen Coder", description: "runs on this machine" },
  { id: "local-model", name: "Local model" },
];

const shape = (rows: readonly Row[]) =>
  rows.map((row) => (row.t === "model" ? `  ${row.model.id}${row.current ? " *" : ""}` : `${row.t}:${row.label} ${row.count}${row.t === "group" && row.open ? " open" : ""}`));

const listing = (more: Partial<Parameters<typeof rowsOf>[1]> = {}) => ({
  query: "",
  current: undefined,
  recent: [],
  open: new Set<string>(),
  ...more,
});

describe("the rows of the model picker", () => {
  it("are the models as the agent gives them, where they are few", () => {
    expect(shape(rowsOf(few, listing({ current: "opus", recent: ["sonnet"] })))).toEqual(["  default", "  opus *", "  sonnet"]);
  });

  it("are by where the models run, where they run in several places", () => {
    expect(providerOf("openai/gpt-5")).toBe("openai");
    expect(providerOf("opus")).toBe("");
    expect(grouped(few)).toBe(false);
    expect(grouped(many)).toBe(true);
    // Where the model in force runs comes first; then the places with the most models.
    expect(shape(rowsOf(many, listing({ current: "anthropic/claude-sonnet", open: new Set(["anthropic"]) })))).toEqual([
      "group:anthropic 2 open",
      "  anthropic/claude-opus",
      "  anthropic/claude-sonnet *",
      "group:openai 3",
      "group:Other 1",
      "group:ollama 1",
    ]);
  });

  it("are by the next part of the id where every model is reached through one service", () => {
    const through: Model[] = [
      { id: "openrouter/~anthropic/claude-opus", name: "openrouter/Anthropic: Claude Opus" },
      { id: "openrouter/~anthropic/claude-sonnet", name: "openrouter/Anthropic: Claude Sonnet" },
      { id: "openrouter/moonshotai/kimi", name: "openrouter/MoonshotAI: Kimi" },
    ];
    expect(depthOf(through)).toBe(1);
    expect(depthOf(many)).toBe(0);
    expect(depthOf(few)).toBe(-1);
    expect(shape(rowsOf(through, listing({ current: "openrouter/moonshotai/kimi", open: new Set(["moonshotai"]) })))).toEqual([
      "group:moonshotai 1 open",
      "  openrouter/moonshotai/kimi *",
      "group:anthropic 2",
    ]);
    // What every name begins with is said once, not on each row.
    expect(sharedPrefix(through.map((model) => model.name))).toBe("openrouter/");
    expect(sharedPrefix(["Thinking: low", "Thinking: medium", "Thinking: high"])).toBe("Thinking: ");
    expect(sharedPrefix(["Low", "Medium"])).toBe("");
    expect(sharedPrefix(["Claude Opus", "Claude Sonnet"])).toBe("");
    expect(sharedPrefix(["Only one"])).toBe("");
  });

  it("begin with the models last picked, the ones the agent still offers", () => {
    const rows = rowsOf(many, listing({ current: "openai/o4", recent: ["openai/o4", "gone/model", "ollama/qwen-coder"] }));
    expect(shape(rows).slice(0, 3)).toEqual(["head:Recent 2", "  openai/o4 *", "  ollama/qwen-coder"]);
    // Each row is its own, though a model is listed twice.
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
  });

  it("are the models that match what was typed, best first", () => {
    expect(matching(many, "gpt").map((model) => model.id)).toEqual(["openai/gpt-5", "openai/gpt-5-mini"]);
    // A name that begins with it, then a word of a name, then anywhere, then the id, then what is said of it.
    expect(matching(many, "o").map((model) => model.id)).toEqual([
      "openai/o4",
      "anthropic/claude-opus",
      "anthropic/claude-sonnet",
      "ollama/qwen-coder",
      "local-model",
      "openai/gpt-5",
      "openai/gpt-5-mini",
    ]);
    expect(matching(many, "machine").map((model) => model.id)).toEqual(["ollama/qwen-coder"]);
    expect(shape(rowsOf(many, listing({ query: "sonnet", current: "anthropic/claude-sonnet" })))).toEqual([
      "head:Matches 1",
      "  anthropic/claude-sonnet *",
    ]);
    expect(shape(rowsOf(many, listing({ query: "nothing like it" })))).toEqual(["head:Matches 0"]);
    // What was typed is not read as a pattern.
    expect(matching(many, "(").length).toBe(0);
  });

  it("mark what was typed in a name", () => {
    expect(marked("Claude Sonnet", "son")).toEqual([
      { text: "Claude ", hit: false },
      { text: "Son", hit: true },
      { text: "net", hit: false },
    ]);
    expect(marked("Opus", "")).toEqual([{ text: "Opus", hit: false }]);
    expect(marked("Opus", "x")).toEqual([{ text: "Opus", hit: false }]);
  });

  it("are gone through by the keyboard, past the headings, round at the ends", () => {
    const rows = rowsOf(many, listing({ recent: ["openai/o4"], open: new Set(["openai"]) }));
    const keys = rows.filter((row) => row.t !== "head").map((row) => row.key);
    expect(moved(rows, null, 1)).toBe(keys[0]);
    expect(moved(rows, null, -1)).toBe(keys[keys.length - 1]);
    expect(moved(rows, keys[0] as string, 1)).toBe(keys[1]);
    expect(moved(rows, keys[0] as string, -1)).toBe(keys[keys.length - 1]);
    expect(moved(rows, keys[keys.length - 1] as string, 1)).toBe(keys[0]);
    expect(moved([], null, 1)).toBeNull();
  });
});

describe("how a mode of an agent is drawn", () => {
  it("is by what is known of the agent", () => {
    expect(modeKind("claude", "default", "Default")).toBe("ask");
    expect(modeKind("claude", "acceptEdits", "Accept Edits")).toBe("edits");
    expect(modeKind("claude", "plan", "Plan Mode")).toBe("plan");
    expect(modeKind("gemini", "autoEdit", "Auto Edit")).toBe("edits");
  });

  it("tells a mode that lets everything through from one that lets edits through", () => {
    expect(modeKind("claude", "bypassPermissions", "Bypass Permissions")).toBe("auto");
    expect(modeKind("claude", "dontAsk", "Don't Ask")).toBe("auto");
    expect(modeKind("codex", "full-auto", "Full auto")).toBe("auto");
    expect(modeKind(undefined, "auto", "Auto")).toBe("auto");
    expect(modeKind(undefined, "auto", "Auto-accept edits")).toBe("edits");
    expect(modeKind("gemini", "yolo", "YOLO")).toBe("auto");
  });

  it("is by what the mode is called, for an agent nothing is known of", () => {
    expect(modeKind("mine", "ask", "Ask")).toBe("ask");
    expect(modeKind("mine", "edits", "Edits")).toBe("edits");
    expect(modeKind("mine", "read-only", "Read only")).toBe("plan");
    expect(modeKind("mine", "architect", "")).toBe("plan");
    expect(modeKind("mine", "zen", "Zen")).toBe("other");
  });
});
