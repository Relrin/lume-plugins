// A shell command an agent ran, as the chat shows it: its tool's name, the command and
// what it is for, and what it printed as lines.
import { describe, expect, it } from "vitest";

import { commandOf, toolNameOf } from "../src/host/conversation.ts";
import { outputLines } from "../src/view/chat/output.ts";

describe("a shell tool", () => {
  it("is named as the agent names it", () => {
    expect(toolNameOf({ toolCallId: "t", _meta: { claudeCode: { toolName: "Bash" } } })).toBe("Bash");
    expect(toolNameOf({ toolCallId: "t", _meta: { other: { toolName: "Bash" } } })).toBeUndefined();
    expect(toolNameOf({ toolCallId: "t" })).toBeUndefined();
  });

  it("keeps its command apart from what it is for", () => {
    expect(commandOf({ command: "cargo test", description: "Run the tests" })).toEqual({ command: "cargo test", about: "Run the tests" });
    expect(commandOf({ command: ["git", "status"] })).toEqual({ command: "git status" });
    expect(commandOf({ path: "src/a.rs" })).toBeUndefined();
    expect(commandOf("cargo test")).toBeUndefined();
  });

  it("shows what it printed without its fence or a terminal's escapes", () => {
    expect(outputLines("```console\nrunning 1 test\nok\n```")).toBe("running 1 test\nok");
    expect(outputLines("````\nhas ``` inside\n````")).toBe("has ``` inside");
    expect(outputLines("\u001b[1m\u001b[32mCompiling\u001b[0m billing")).toBe("Compiling billing");
    expect(outputLines("10%\r50%\r100%\r\ndone")).toBe("100%\ndone");
    expect(outputLines("plain\noutput")).toBe("plain\noutput");
  });
});
