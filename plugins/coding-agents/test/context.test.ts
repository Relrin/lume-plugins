// What a turn took, read from an agent's answer, and how what fills the context is split.
import { describe, expect, it } from "vitest";

import { addModels, addTokens, tookOf } from "../src/host/tokens.ts";
import type { Block } from "../src/shared.ts";
import { charsOf, spreadOf } from "../src/view/chat/pickers/context.ts";

describe("what a turn took", () => {
  it("reads the protocol's split of the turn's tokens", () => {
    const took = tookOf({
      stopReason: "end_turn",
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 115, cachedReadTokens: 100, thoughtTokens: null },
    });
    expect(took).toEqual({ tokens: { input: 10, cacheRead: 100, output: 5, total: 115 } });
  });

  it("falls back on the quota an agent puts under _meta, with each model's share", () => {
    const counted = (input: number, output: number) => ({
      inputTokens: input,
      cachedInputTokens: 0,
      cachedWriteTokens: 0,
      outputTokens: output,
      reasoningOutputTokens: 0,
      totalTokens: input + output,
    });
    const took = tookOf({
      stopReason: "end_turn",
      _meta: {
        quota: {
          token_count: counted(30, 7),
          model_usage: [
            { model: "big", token_count: counted(20, 5) },
            { model: "small", token_count: counted(10, 2) },
            { model: "idle", token_count: counted(0, 0) },
            { token_count: counted(1, 1) },
          ],
        },
      },
    });
    expect(took.tokens).toEqual({ input: 30, cacheRead: 0, cacheWrite: 0, output: 7, thought: 0, total: 37 });
    expect(took.models).toEqual([
      { model: "big", total: 25 },
      { model: "small", total: 12 },
    ]);
  });

  it("is nothing where the agent says nothing", () => {
    expect(tookOf({ stopReason: "end_turn" })).toEqual({});
    expect(tookOf(null)).toEqual({});
    expect(tookOf({ usage: { inputTokens: -1, outputTokens: "many" } })).toEqual({});
  });

  it("adds up turns, keeping a count only one of them has", () => {
    expect(addTokens({ input: 1, output: 2 }, { input: 3, cacheRead: 4 })).toEqual({ input: 4, output: 2, cacheRead: 4 });
    expect(addTokens(undefined, { output: 2 })).toEqual({ output: 2 });
    expect(
      addModels(
        [
          { model: "a", total: 5 },
          { model: "b", total: 1 },
        ],
        [{ model: "b", total: 10 }],
      ),
    ).toEqual([
      { model: "b", total: 11 },
      { model: "a", total: 5 },
    ]);
  });
});

describe("what fills the context", () => {
  const blocks: Block[] = [
    { id: "u", t: "user", text: "x".repeat(400) },
    { id: "a", t: "text", md: "y".repeat(800) },
    {
      id: "t",
      t: "tool",
      title: "Read",
      kind: "read",
      status: "ok",
      locations: [],
      parts: [{ p: "text", text: "z".repeat(1_196) }],
    },
    // A subagent's own tool, which is in its context and not this one.
    {
      id: "s",
      t: "tool",
      title: "Read",
      kind: "read",
      status: "ok",
      locations: [],
      parts: [{ p: "text", text: "w".repeat(4_000) }],
      parent: "t",
    },
    { id: "k", t: "think", text: "v".repeat(4_000) },
  ];

  it("counts the conversation by what it is", () => {
    expect(charsOf(blocks)).toEqual({ you: 400, answers: 800, tools: 1_200 });
  });

  it("puts the rest of what is in use down to the agent", () => {
    expect(spreadOf(blocks, 10_000)).toEqual({
      summarised: false,
      parts: [
        { id: "agent", label: "Instructions, tools and the rest", tokens: 9_400 },
        { id: "you", label: "Your messages", tokens: 100 },
        { id: "answers", label: "Answers", tokens: 200 },
        { id: "tools", label: "Tool calls and results", tokens: 300 },
      ],
    });
  });

  it("scales the conversation down where the agent kept less of it", () => {
    const spread = spreadOf(blocks, 300);
    expect(spread.summarised).toBe(true);
    expect(spread.parts.map((part) => [part.id, part.tokens])).toEqual([
      ["you", 50],
      ["answers", 100],
      ["tools", 150],
    ]);
  });
});
