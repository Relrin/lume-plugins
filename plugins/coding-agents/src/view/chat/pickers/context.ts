/**
 * What fills an agent's context, as far as it can be told. An agent says how many tokens
 * are in use and how many fit, and no more: what the conversation shown here holds is
 * estimated from its text, and the rest of what is in use is the agent's own (its
 * instructions, the tools it describes to the model, files it keeps in mind, and whatever
 * it did not show). Where the estimate comes to more than is in use, the agent has
 * summarised or dropped older parts, and the parts are scaled down to what is in use.
 */

import type { Block, ToolPart } from "../../../shared.ts";

export type PartId = "agent" | "you" | "answers" | "tools";

export interface Part {
  readonly id: PartId;
  readonly label: string;
  readonly tokens: number;
}

export interface Spread {
  readonly parts: readonly Part[];
  /** The agent kept less than the conversation shown: older parts are summarised. */
  readonly summarised: boolean;
}

/** Characters to a token, near enough for prose and code alike. */
const CHARS_PER_TOKEN = 4;

const LABELS: Readonly<Record<PartId, string>> = {
  agent: "Instructions, tools and the rest",
  you: "Your messages",
  answers: "Answers",
  tools: "Tool calls and results",
};

function partChars(part: ToolPart): number {
  if (part.p === "text") return part.text.length;
  if (part.p === "diff") return (part.oldText?.length ?? 0) + part.newText.length;
  return 0;
}

/** Characters of the conversation shown, by what they are. */
export function charsOf(blocks: readonly Block[]): Record<Exclude<PartId, "agent">, number> {
  const chars = { you: 0, answers: 0, tools: 0 };
  // After a compaction the agent holds its summary in place of what came before.
  let from = 0;
  for (let at = blocks.length - 1; at >= 0; at -= 1) {
    const block = blocks[at];
    if (block?.t === "compact" && block.status === "done") {
      from = at;
      break;
    }
  }
  for (const block of blocks.slice(from)) {
    if (block.t === "compact") chars.answers += block.status === "done" ? block.md.length : 0;
    else if (block.t === "user") chars.you += block.text.length;
    else if (block.t === "text") chars.answers += block.md.length;
    // What a subagent did is in its own context, not this one: only what it answered is.
    else if (block.t === "tool" && block.parent === undefined) {
      chars.tools += block.title.length + (block.input?.length ?? 0);
      for (const part of block.parts) chars.tools += partChars(part);
    }
  }
  return chars;
}

/** How the tokens in use split, the largest known part first after the agent's own. */
export function spreadOf(blocks: readonly Block[], used: number): Spread {
  const chars = charsOf(blocks);
  const shown = (["you", "answers", "tools"] as const).map((id) => ({
    id,
    tokens: Math.ceil(chars[id] / CHARS_PER_TOKEN),
  }));
  const sum = shown.reduce((all, part) => all + part.tokens, 0);
  const summarised = sum > used;
  const scale = summarised && sum > 0 ? used / sum : 1;
  const parts: Part[] = [];
  if (!summarised) parts.push({ id: "agent", label: LABELS.agent, tokens: used - sum });
  for (const part of shown) {
    const tokens = Math.round(part.tokens * scale);
    if (tokens > 0) parts.push({ id: part.id, label: LABELS[part.id], tokens });
  }
  return { parts, summarised };
}
