// A conversation's title: the agent's, until the user gives it one of their own.
import { describe, expect, it } from "vitest";

import { Conversation } from "../src/host/conversation.ts";

describe("a conversation's title", () => {
  it("is the agent's latest until the user names it", () => {
    const conv = new Conversation();
    conv.apply({ sessionUpdate: "session_info_update", title: "Fix the rounding" }, 0);
    expect(conv.offer.title).toBe("Fix the rounding");

    conv.name("Tax drift");
    expect(conv.offer.title).toBe("Tax drift");
    expect(conv.named).toBe("Tax drift");

    // The agent's later titles are kept, not shown.
    conv.apply({ sessionUpdate: "session_info_update", title: "QST rounding drift" }, 0);
    expect(conv.offer.title).toBe("Tax drift");
    expect(conv.agentTitle).toBe("QST rounding drift");

    conv.name(null);
    expect(conv.offer.title).toBe("QST rounding drift");
    expect(conv.named).toBeNull();
  });

  it("has none again where the agent never gave one", () => {
    const conv = new Conversation();
    conv.name("Mine");
    conv.drain();
    conv.offerChanged = false;
    conv.name(null);
    expect(conv.offer.title).toBeUndefined();
    expect(conv.offerChanged).toBe(true);
  });
});
