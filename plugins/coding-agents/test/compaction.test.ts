// A compaction of the agent's context, as the protocol tells it: its own entry with the
// summary, never the user's words.
import { describe, expect, it } from "vitest";

import { CAPABILITIES } from "../src/host/acp.ts";
import { Conversation, settled } from "../src/host/conversation.ts";
import { charsOf } from "../src/view/chat/pickers/context.ts";

describe("a compaction", () => {
  it("is asked for, so the agent does not give its summary as the user's words", () => {
    expect(CAPABILITIES.session.compaction).toEqual({});
  });

  it("given again shows as done, with its summary", () => {
    const conv = new Conversation();
    conv.apply({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "Fix the build" } }, 0);
    conv.apply(
      {
        sessionUpdate: "compaction_update",
        compactionId: "u1",
        status: "completed",
        summary: [{ type: "text", text: "## Summary\n\n1. The build was fixed." }],
      },
      0,
    );
    conv.apply({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Done." } }, 0);
    expect(conv.blocks.map((block) => block.t)).toEqual(["user", "compact", "text"]);
    expect(conv.blocks[1]).toEqual({ id: "c:u1", t: "compact", status: "done", md: "## Summary\n\n1. The build was fixed." });
  });

  it("under way takes its summary in pieces, then its end", () => {
    const conv = new Conversation();
    conv.apply({ sessionUpdate: "compaction_update", compactionId: "k", status: "in_progress" }, 0);
    expect(conv.blocks[0]).toMatchObject({ t: "compact", status: "running", md: "" });
    for (const piece of ["Part ", "one."]) {
      conv.apply({ sessionUpdate: "compaction_summary_chunk", compactionId: "k", content: { type: "text", text: piece } }, 0);
    }
    conv.apply({ sessionUpdate: "compaction_update", compactionId: "k", status: "completed" }, 0);
    expect(conv.blocks).toEqual([{ id: "c:k", t: "compact", status: "done", md: "Part one." }]);
  });

  it("that failed keeps what went wrong, and one left under way is stopped", () => {
    const conv = new Conversation();
    conv.apply({ sessionUpdate: "compaction_update", compactionId: "f", status: "failed", error: "Too long" }, 0);
    expect(conv.blocks[0]).toMatchObject({ status: "failed", error: "Too long" });
    expect(settled({ id: "c:r", t: "compact", status: "running", md: "" })).toMatchObject({ status: "stopped" });
  });

  it("leaves only its summary and what came after in the context's count", () => {
    const chars = charsOf([
      { id: "b1", t: "user", text: "x".repeat(500) },
      { id: "c:1", t: "compact", status: "done", md: "y".repeat(40) },
      { id: "b2", t: "user", text: "zz" },
    ]);
    expect(chars).toEqual({ you: 2, answers: 40, tools: 0 });
  });
});
