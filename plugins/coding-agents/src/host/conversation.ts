/**
 * A conversation as it is shown, built from what an agent says. It keeps the blocks
 * and what the agent offers (modes, models, commands), and writes down each change as
 * an op for the views, which apply the same ops to their own copy.
 *
 * Nothing here calls anything: it is given what happened and when.
 */

import type {
  AgentOption,
  Attachment,
  Block,
  CompactStatus,
  Mode,
  Model,
  Op,
  PermOption,
  SlashCommand,
  ToolKind,
  ToolPart,
  ToolStatus,
  Usage,
} from "../shared.ts";
import {
  type ConfigOption,
  type ContentBlock,
  type PermissionRequest,
  type SessionSetup,
  type SessionUpdate,
  type ToolCallContent,
  type ToolCallFields,
  valuesOf,
} from "./acp.ts";
import { addModels, addTokens, type Took } from "./tokens.ts";

const KINDS: readonly ToolKind[] = [
  "read",
  "edit",
  "delete",
  "move",
  "search",
  "execute",
  "think",
  "fetch",
  "switch_mode",
  "other",
];

/** The most of one tool's text that is kept; the rest is cut, and said to be. */
const PART_MAX = 200_000;
/** The most of what a tool was given that is kept to show. */
const INPUT_MAX = 4_000;

function kindOf(kind: string | null | undefined): ToolKind {
  return KINDS.includes(kind as ToolKind) ? (kind as ToolKind) : "other";
}

function statusOf(status: ToolCallFields["status"]): ToolStatus {
  if (status === "in_progress") return "run";
  if (status === "completed") return "ok";
  if (status === "failed") return "fail";
  return "pending";
}

function cut(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n… ${text.length - max} more characters not shown` : text;
}

/** The most of a choice's description that a menu shows. */
const ABOUT_MAX = 140;

/** What a menu says under a choice: the first line of what the agent says of it, kept short. */
function brief(text: string | null | undefined): string {
  if (typeof text !== "string") return "";
  const line = text.trim().split(/\r?\n/)[0] ?? "";
  return line.length > ABOUT_MAX ? `${line.slice(0, ABOUT_MAX - 1).trimEnd()}…` : line;
}

/** What a content block says, as Markdown. */
/** What a compaction update or a piece of its summary carries. */
type CompactionFields =
  | { sessionUpdate: "compaction_update"; compactionId?: unknown; status?: unknown; summary?: ContentBlock[] | null; error?: unknown }
  | { sessionUpdate: "compaction_summary_chunk"; compactionId?: unknown; content?: ContentBlock; error?: undefined };

/** A compaction's state as the agent names it; one this plugin does not know is under way. */
export function compactStatusOf(status: unknown): CompactStatus {
  if (status === "completed") return "done";
  if (status === "failed") return "failed";
  if (status === "cancelled") return "stopped";
  return "running";
}

export function textOf(content: ContentBlock | null | undefined): string {
  if (!content || typeof content !== "object") return "";
  switch (content.type) {
    case "text":
      return typeof content.text === "string" ? content.text : "";
    case "resource_link":
      return `[${content.title ?? content.name ?? content.uri}](${content.uri})`;
    case "resource":
      if (!content.resource) return "";
      return "text" in content.resource && typeof content.resource.text === "string"
        ? content.resource.text
        : (content.resource.uri ?? "");
    case "image":
      return "*(an image)*";
    case "audio":
      return "*(a recording)*";
    default:
      return "";
  }
}

function partsOf(content: ToolCallContent[] | null | undefined): ToolPart[] {
  const parts: ToolPart[] = [];
  for (const piece of content ?? []) {
    if (!piece || typeof piece !== "object") continue;
    if (piece.type === "diff" && typeof piece.path === "string" && typeof piece.newText === "string") {
      parts.push({
        p: "diff",
        path: piece.path,
        oldText: typeof piece.oldText === "string" ? cut(piece.oldText, PART_MAX) : null,
        newText: cut(piece.newText, PART_MAX),
      });
    } else if (piece.type === "terminal" && typeof piece.terminalId === "string") {
      parts.push({ p: "terminal", id: piece.terminalId });
    } else if (piece.type === "content" && piece.content) {
      const inner = piece.content;
      if (inner.type === "image" && typeof inner.data === "string") {
        parts.push({ p: "image", data: inner.data, mime: inner.mimeType });
      } else {
        const text = textOf(inner);
        if (text !== "") parts.push({ p: "text", text: cut(text, PART_MAX) });
      }
    }
  }
  return parts;
}

function inputOf(raw: unknown): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === "string") return cut(raw, INPUT_MAX);
  try {
    const text = JSON.stringify(raw, null, 2);
    return text === "{}" ? undefined : cut(text, INPUT_MAX);
  } catch {
    return undefined;
  }
}

/**
 * Whether a tool call starts a subagent: it says it started a session of its own, or it
 * was given the kind of subagent to start, as Claude Code's Task is.
 */
export function startsSubagent(fields: ToolCallFields): boolean {
  if ((fields.content ?? []).some((piece) => piece?.type === "session")) return true;
  const input = fields.rawInput;
  return typeof input === "object" && input !== null && typeof (input as Record<string, unknown>)["subagent_type"] === "string";
}

/** The tool's own name, where the agent says it: Claude Code's "Bash", "Read", "Grep". */
export function toolNameOf(fields: ToolCallFields): string | undefined {
  const meta = fields._meta;
  const own = typeof meta === "object" && meta !== null ? meta["claudeCode"] : undefined;
  const name = typeof own === "object" && own !== null ? (own as Record<string, unknown>)["toolName"] : undefined;
  return typeof name === "string" && name !== "" ? cut(name, 60) : undefined;
}

/** The command a shell tool was given and what it is for, from what it was given. */
export function commandOf(raw: unknown): { command: string; about?: string } | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const fields = raw as Record<string, unknown>;
  const command = fields["command"] ?? fields["cmd"];
  const line = typeof command === "string" ? command : Array.isArray(command) && command.every((part) => typeof part === "string") ? command.join(" ") : undefined;
  if (line === undefined || line.trim() === "") return undefined;
  const about = fields["description"];
  return { command: cut(line, INPUT_MAX), ...(typeof about === "string" && about.trim() !== "" ? { about: cut(about, 400) } : {}) };
}

/** The subagent call a tool ran under, as the block id of that call, where the agent says. */
export function parentOf(fields: ToolCallFields): string | undefined {
  const meta = fields._meta;
  const own = typeof meta === "object" && meta !== null ? meta["claudeCode"] : undefined;
  const parent = typeof own === "object" && own !== null ? (own as Record<string, unknown>)["parentToolUseId"] : undefined;
  return typeof parent === "string" && parent !== "" ? `t:${parent}` : undefined;
}

function locationsOf(locations: ToolCallFields["locations"]): { path: string; line?: number }[] {
  return (locations ?? [])
    .filter((place) => place && typeof place.path === "string")
    .map((place) => (typeof place.line === "number" ? { path: place.path, line: place.line } : { path: place.path }));
}

/** What an agent offers and has chosen, which the composer shows. */
export interface Offer {
  modes: Mode[];
  mode?: string;
  models: Model[];
  model?: string;
  efforts: Mode[];
  effort?: string;
  /** The agent's options that are none of those three. */
  options: AgentOption[];
  commands: SlashCommand[];
  usage?: Usage;
  title?: string;
}

/** Which of the protocol's two ways a choice is set by. */
export interface Sources {
  /** The id of the agent's own option for it, where it offers the choice as one. */
  mode?: string;
  model?: string;
  effort?: string;
}

export class Conversation {
  blocks: Block[] = [];
  offer: Offer = { modes: [], models: [], efforts: [], options: [], commands: [] };
  sources: Sources = {};
  /** Whether what the agent offers changed since it was last asked. */
  offerChanged = false;
  /** The title the user gave the conversation: the agent's own titles do not replace it. */
  named: string | null = null;
  /** The agent's latest title, which is shown again once the user's is taken away. */
  agentTitle: string | undefined;
  /**
   * Whether the agent is giving the conversation again from its start: what it gives
   * comes all at once, so how long a tool or a thought took is not known.
   */
  givenAgain = false;

  private ops: Op[] = [];
  private serial = 0;
  /** The block still being written, of each kind that is written in pieces. */
  private writing: { id: string; t: "text" | "think" | "user"; since: number } | null = null;
  private started = new Map<string, number>();

  constructor(blocks: readonly Block[] = []) {
    this.blocks = blocks.map((block) => settled(block));
    for (const block of this.blocks) {
      const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
      if (number > this.serial) this.serial = number;
    }
  }

  /** The changes since the last time this was asked, with runs of text joined. */
  drain(): Op[] {
    const out: Op[] = [];
    for (const op of this.ops) {
      const last = out[out.length - 1];
      if (op.o === "append" && last?.o === "append" && last.id === op.id) {
        out[out.length - 1] = { o: "append", id: op.id, text: last.text + op.text };
      } else {
        out.push(op);
      }
    }
    this.ops = [];
    return out;
  }

  get pending(): boolean {
    return this.ops.length > 0;
  }

  /** Forgets everything shown, as when the agent gives the conversation again. */
  reset(): void {
    this.blocks = [];
    this.writing = null;
    this.started.clear();
    this.ops.push({ o: "reset" });
  }

  /** Shows these blocks in place of whatever is shown: a copy that was kept. */
  restore(blocks: readonly Block[]): void {
    this.reset();
    for (const block of blocks) this.put(settled(block));
    for (const block of blocks) {
      const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
      if (number > this.serial) this.serial = number;
    }
  }

  user(text: string, atts: readonly Attachment[] | undefined, now: number): void {
    this.finish(now);
    this.put({ id: this.id(), t: "user", text, ...(atts && atts.length > 0 ? { atts } : {}) });
  }

  note(text: string, tone: "info" | "warn" | "error" = "info", now = 0): void {
    this.finish(now);
    // Said once: the same note again right after itself tells nobody anything.
    const last = this.blocks[this.blocks.length - 1];
    if (last?.t === "note" && last.text === text) return;
    this.put({ id: this.id(), t: "note", text, tone });
  }

  /** What the agent offers when a session opens. */
  setup(setup: SessionSetup): void {
    if (setup.modes && Array.isArray(setup.modes.availableModes)) {
      this.offer.modes = setup.modes.availableModes.map((mode) => ({
        id: mode.id,
        name: mode.name,
        ...(mode.description ? { description: mode.description } : {}),
      }));
      this.offer.mode = setup.modes.currentModeId;
      delete this.sources.mode;
    }
    if (setup.models && Array.isArray(setup.models.availableModels)) {
      this.offer.models = setup.models.availableModels.map((model) => ({
        id: model.modelId,
        name: model.name,
        ...(model.description ? { description: model.description } : {}),
      }));
      this.offer.model = setup.models.currentModelId;
      delete this.sources.model;
    }
    if (Array.isArray(setup.configOptions)) this.config(setup.configOptions);
    this.offerChanged = true;
  }

  /**
   * The agent's own options, all of them as they stand. The ones for the mode, the
   * model and the effort are shown as those; the rest are kept in the agent's order.
   */
  config(options: readonly ConfigOption[]): void {
    const others: AgentOption[] = [];
    for (const option of options) {
      if (!option || typeof option.id !== "string") continue;
      const about = brief(option.description);
      const described = {
        id: option.id,
        name: typeof option.name === "string" && option.name !== "" ? option.name : option.id,
        ...(about ? { description: about } : {}),
        ...(typeof option.category === "string" && option.category !== "" ? { category: option.category } : {}),
      };
      if (option.type === "boolean" && typeof option.currentValue === "boolean") {
        others.push({ ...described, type: "boolean", value: option.currentValue });
        continue;
      }
      if (option.type !== "select" || typeof option.currentValue !== "string") continue;
      const values = valuesOf(option).map((value) => {
        const said = brief(value.description);
        return { id: value.value, name: value.name, ...(said ? { description: said } : {}) };
      });
      if (option.category === "mode") {
        this.offer.modes = values;
        this.offer.mode = option.currentValue;
        this.sources.mode = option.id;
      } else if (option.category === "model") {
        this.offer.models = values;
        this.offer.model = option.currentValue;
        this.sources.model = option.id;
      } else if (option.category === "thought_level") {
        this.offer.efforts = values;
        this.offer.effort = option.currentValue;
        this.sources.effort = option.id;
      } else {
        others.push({ ...described, type: "select", value: option.currentValue, choices: values });
      }
    }
    this.offer.options = others;
    this.offerChanged = true;
  }

  /** Takes one thing the agent said. */
  apply(update: SessionUpdate, now: number): void {
    switch (update.sessionUpdate) {
      case "agent_message_chunk":
        this.write("text", textOf((update as { content: ContentBlock }).content), now);
        return;
      case "agent_thought_chunk":
        this.write("think", textOf((update as { content: ContentBlock }).content), now);
        return;
      case "user_message_chunk":
        this.write("user", textOf((update as { content: ContentBlock }).content), now);
        return;
      case "tool_call":
      case "tool_call_update":
        this.tool(update as ToolCallFields, now);
        return;
      case "compaction_update":
      case "compaction_summary_chunk":
        this.compaction(update as CompactionFields, now);
        return;
      case "plan": {
        const entries = ((update as { entries?: unknown }).entries as
          | { content: string; priority?: string; status: "pending" | "in_progress" | "completed" }[]
          | undefined) ?? [];
        this.finish(now);
        const block: Block = {
          id: "plan",
          t: "plan",
          entries: entries
            .filter((entry) => entry && typeof entry.content === "string")
            .map((entry) => ({
              content: entry.content,
              status: entry.status,
              ...(entry.priority ? { priority: entry.priority } : {}),
            })),
        };
        // One plan is shown, where it first appeared, and kept up to date.
        this.put(block);
        return;
      }
      case "available_commands_update": {
        const commands = (update as { availableCommands?: unknown }).availableCommands;
        this.offer.commands = (Array.isArray(commands) ? commands : [])
          .filter((command) => command && typeof command.name === "string")
          .map((command: { name: string; description?: string; input?: { hint?: string } | null }) => ({
            name: command.name,
            ...(command.description ? { description: command.description } : {}),
            ...(command.input?.hint ? { hint: command.input.hint } : {}),
          }));
        this.offerChanged = true;
        return;
      }
      case "current_mode_update": {
        const mode = (update as { currentModeId?: unknown }).currentModeId;
        if (typeof mode === "string") {
          this.offer.mode = mode;
          this.offerChanged = true;
        }
        return;
      }
      case "config_option_update": {
        const options = (update as { configOptions?: unknown }).configOptions;
        if (Array.isArray(options)) this.config(options as ConfigOption[]);
        return;
      }
      case "session_info_update": {
        const title = (update as { title?: unknown }).title;
        if (typeof title === "string" && title.trim() !== "") this.agentSaid(title);
        return;
      }
      case "usage_update": {
        const told = update as { used?: unknown; size?: unknown; cost?: { amount?: unknown; currency?: unknown } };
        // What the update leaves out stands: an agent says the cost when a turn ends, and
        // only how full the context is in between.
        const usage: { -readonly [Key in keyof Usage]: Usage[Key] } = { ...this.offer.usage };
        if (typeof told.used === "number") usage.used = told.used;
        if (typeof told.size === "number") usage.size = told.size;
        if (typeof told.cost?.amount === "number") {
          usage.cost = `${told.cost.amount.toFixed(2)} ${typeof told.cost.currency === "string" ? told.cost.currency : ""}`.trim();
        }
        this.offer.usage = usage;
        this.offerChanged = true;
        return;
      }
      default:
        return;
    }
  }

  /** A question of the agent's about a tool, as a block the user answers. */
  permission(request: PermissionRequest, now: number): string {
    this.finish(now);
    const call = request.toolCall ?? { toolCallId: "" };
    const known = this.find(`t:${call.toolCallId}`);
    const tool = known?.t === "tool" ? known : null;
    const parts = call.content ? partsOf(call.content) : (tool?.parts ?? []);
    const options: PermOption[] = (request.options ?? [])
      .filter((option) => option && typeof option.optionId === "string")
      .map((option) => ({ id: option.optionId, name: option.name ?? option.optionId, kind: option.kind ?? "" }));
    const id = this.id();
    this.put({
      id,
      t: "perm",
      title: call.title ?? tool?.title ?? "The agent asks to go on",
      kind: kindOf(call.kind ?? tool?.kind),
      parts,
      locations: call.locations ? locationsOf(call.locations) : (tool?.locations ?? []),
      options,
    });
    return id;
  }

  /** How a question was answered: with an option, or by the turn being stopped. */
  resolve(id: string, chosen: string | null): void {
    const block = this.find(id);
    if (block?.t !== "perm" || block.chosen !== undefined || block.cancelled) return;
    this.put(chosen === null ? { ...block, cancelled: true } : { ...block, chosen });
  }

  /** The questions nobody has answered yet. */
  open(): string[] {
    return this.blocks
      .filter((block) => block.t === "perm" && block.chosen === undefined && !block.cancelled)
      .map((block) => block.id);
  }

  /** Ends the block that is being written, and nothing else: what still runs is left so. */
  finishWriting(now: number): void {
    this.finish(now);
  }

  /**
   * Takes these blocks as the conversation now stands, from the agent giving it again: a
   * block that is as it was stays as it is, and only what changed or was added is sent
   * on. They are numbered as this conversation numbers them, so that a conversation given
   * again ends as the earlier giving did, plus what came after; one whose blocks are not
   * so, as after the agent shortened it, is shown again whole.
   *
   * How long something took is not in what is given again: it is counted from when a
   * tool was first seen running here. Says whether anything changed.
   */
  adopt(given: readonly Block[], now: number): boolean {
    const prefix = this.blocks.every((block, index) => given[index]?.id === block.id);
    let changed = !prefix;
    if (!prefix) this.reset();
    this.writing = null;
    for (const block of given) {
      const before = this.find(block.id);
      const next = this.timed(block, before, now);
      if (before !== undefined && sameBlock(before, next)) continue;
      this.put(next);
      changed = true;
    }
    for (const block of given) {
      const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
      if (number > this.serial) this.serial = number;
    }
    return changed;
  }

  /** A block given again, with the times this conversation counted in place of the given ones. */
  private timed(block: Block, before: Block | undefined, now: number): Block {
    if (block.t === "think") {
      const { ms: _ms, ...rest } = block;
      const kept = before?.t === "think" ? before.ms : undefined;
      return kept !== undefined ? { ...rest, ms: kept } : rest;
    }
    if (block.t !== "tool") return block;
    const { ms: _ms, sub, ...rest } = block;
    const old = before?.t === "tool" ? before : undefined;
    const running = block.status === "run" || block.status === "pending";
    if (running && !this.started.has(block.id)) this.started.set(block.id, now);
    let ms = old?.ms;
    if (!running && old !== undefined && (old.status === "run" || old.status === "pending")) {
      const since = this.started.get(block.id);
      if (since !== undefined) ms = Math.max(0, now - since);
    }
    if (!running) this.started.delete(block.id);
    const at = old?.sub?.at ?? (sub !== undefined ? now : undefined);
    return {
      ...rest,
      ...(ms !== undefined ? { ms } : {}),
      ...(sub !== undefined && at !== undefined ? { sub: { ...sub, at } } : {}),
    };
  }

  /** The turn is over: nothing is being written any more, and nothing still runs. */
  /** A title of the agent's, which is shown unless the user gave the conversation one. */
  agentSaid(title: string): void {
    this.agentTitle = title;
    if (this.named !== null || this.offer.title === title) return;
    this.offer.title = title;
    this.offerChanged = true;
  }

  /** Gives the conversation the user's title, or takes it away for the agent's. */
  name(title: string | null): void {
    this.named = title;
    const shown = title ?? this.agentTitle;
    if (shown === this.offer.title) return;
    if (shown === undefined) delete this.offer.title;
    else this.offer.title = shown;
    this.offerChanged = true;
  }

  /** What a finished turn took, where the agent said: the turn's own, and all turns' together. */
  took(took: Took): void {
    if (!took.tokens && !took.models) return;
    const usage = { ...this.offer.usage };
    if (took.tokens) {
      usage.turn = took.tokens;
      usage.spent = addTokens(usage.spent, took.tokens);
    }
    if (took.models) usage.models = addModels(usage.models, took.models);
    this.offer.usage = usage;
    this.offerChanged = true;
  }

  endTurn(now: number, stopped: boolean): void {
    this.finish(now);
    for (const block of this.blocks) {
      if (block.t === "tool" && (block.status === "run" || block.status === "pending")) {
        const since = this.started.get(block.id);
        this.put({
          ...block,
          status: stopped ? "fail" : "ok",
          ...(since !== undefined ? { ms: Math.max(0, now - since) } : {}),
        });
      }
    }
    for (const id of this.open()) this.resolve(id, null);
    this.started.clear();
  }

  private id(): string {
    this.serial += 1;
    return `b${this.serial}`;
  }

  private find(id: string): Block | undefined {
    return this.blocks.find((block) => block.id === id);
  }

  private put(block: Block): void {
    const at = this.blocks.findIndex((one) => one.id === block.id);
    if (at >= 0) this.blocks[at] = block;
    else this.blocks.push(block);
    this.ops.push({ o: "block", block });
  }

  /** Ends the block that is being written, if one is. */
  private finish(now: number): void {
    const writing = this.writing;
    if (!writing) return;
    this.writing = null;
    const block = this.find(writing.id);
    if (!block) return;
    if (block.t === "text") this.put({ id: block.id, t: "text", md: block.md });
    else if (block.t === "think") {
      const ms = this.givenAgain ? undefined : Math.max(0, now - writing.since);
      this.put({ id: block.id, t: "think", text: block.text, ...(ms !== undefined ? { ms } : {}) });
    }
  }

  private write(t: "text" | "think" | "user", text: string, now: number): void {
    if (text === "") return;
    if (this.writing?.t === t) {
      const id = this.writing.id;
      const at = this.blocks.findIndex((block) => block.id === id);
      const block = this.blocks[at];
      if (block?.t === "text") this.blocks[at] = { ...block, md: block.md + text };
      else if (block?.t === "think") this.blocks[at] = { ...block, text: block.text + text };
      else if (block?.t === "user") this.blocks[at] = { ...block, text: block.text + text };
      this.ops.push({ o: "append", id, text });
      return;
    }
    this.finish(now);
    const id = this.id();
    this.writing = { id, t, since: now };
    if (t === "text") this.put({ id, t, md: text, streaming: true });
    else if (t === "think") this.put({ id, t, text, streaming: true });
    else this.put({ id, t, text });
  }

  /** A compaction of the agent's context: its state, its whole summary, or more of it. */
  private compaction(fields: CompactionFields, now: number): void {
    if (typeof fields.compactionId !== "string" || fields.compactionId === "") return;
    const id = `c:${fields.compactionId}`;
    const before = this.find(id);
    const known = before?.t === "compact" ? before : null;
    if (!known) this.finish(now);
    let md = known?.md ?? "";
    if (fields.sessionUpdate === "compaction_summary_chunk") md += textOf(fields.content);
    else if (Array.isArray(fields.summary)) md = fields.summary.map(textOf).join("");
    const status =
      fields.sessionUpdate === "compaction_update" ? compactStatusOf(fields.status) : (known?.status ?? "running");
    const error = typeof fields.error === "string" && fields.error !== "" ? fields.error : known?.error;
    this.put({ id, t: "compact", status, md, ...(error !== undefined ? { error } : {}) });
  }

  private tool(fields: ToolCallFields, now: number): void {
    if (typeof fields.toolCallId !== "string" || fields.toolCallId === "") return;
    const id = `t:${fields.toolCallId}`;
    const before = this.find(id);
    const known = before?.t === "tool" ? before : null;
    if (!known) this.finish(now);
    const status = fields.status ? statusOf(fields.status) : (known?.status ?? "pending");
    if (!this.started.has(id)) this.started.set(id, now);
    const done = status === "ok" || status === "fail";
    const since = this.started.get(id);
    const input = fields.rawInput !== undefined ? inputOf(fields.rawInput) : known?.input;
    const ms = done && since !== undefined && !this.givenAgain ? Math.max(0, now - since) : known?.ms;
    const sub = known?.sub ?? (startsSubagent(fields) ? { at: since ?? now } : undefined);
    const parent = known?.parent ?? parentOf(fields);
    const name = toolNameOf(fields) ?? known?.name;
    const shell = fields.rawInput !== undefined ? commandOf(fields.rawInput) : undefined;
    const command = shell?.command ?? known?.command;
    const about = shell ? shell.about : known?.about;
    this.put({
      id,
      t: "tool",
      title: (typeof fields.title === "string" && fields.title !== "" ? fields.title : known?.title) ?? "Tool",
      kind: fields.kind ? kindOf(fields.kind) : (known?.kind ?? "other"),
      status,
      locations: fields.locations ? locationsOf(fields.locations) : (known?.locations ?? []),
      parts: fields.content ? partsOf(fields.content) : (known?.parts ?? []),
      ...(ms !== undefined ? { ms } : {}),
      ...(input !== undefined ? { input } : {}),
      ...(name !== undefined ? { name } : {}),
      ...(command !== undefined ? { command } : {}),
      ...(about !== undefined ? { about } : {}),
      ...(sub !== undefined ? { sub } : {}),
      ...(parent !== undefined && parent !== id ? { parent } : {}),
    });
    if (done) this.started.delete(id);
  }
}

/** Whether two blocks show the same. */
function sameBlock(one: Block, other: Block): boolean {
  return one === other || JSON.stringify(one) === JSON.stringify(other);
}

/** A block as it is once nothing is happening any more: kept, or read back. */
export function settled(block: Block): Block {
  if (block.t === "text" && block.streaming) return { id: block.id, t: "text", md: block.md };
  if (block.t === "think" && block.streaming) {
    return { id: block.id, t: "think", text: block.text, ...(block.ms !== undefined ? { ms: block.ms } : {}) };
  }
  if (block.t === "tool" && (block.status === "run" || block.status === "pending")) return { ...block, status: "fail" };
  if (block.t === "perm" && block.chosen === undefined && !block.cancelled) return { ...block, cancelled: true };
  if (block.t === "compact" && block.status === "running") return { ...block, status: "stopped" };
  return block;
}

/** Applies a change to a copy of a conversation's blocks, as a view does. */
export function applyOp(blocks: readonly Block[], op: Op): readonly Block[] {
  if (op.o === "reset") return [];
  if (op.o === "block") {
    const at = blocks.findIndex((block) => block.id === op.block.id);
    if (at < 0) return [...blocks, op.block];
    const next = blocks.slice();
    next[at] = op.block;
    return next;
  }
  if (op.o === "append") {
    const at = blocks.findIndex((block) => block.id === op.id);
    const block = blocks[at];
    if (!block) return blocks;
    const next = blocks.slice();
    if (block.t === "text") next[at] = { ...block, md: block.md + op.text };
    else if (block.t === "think" || block.t === "user") next[at] = { ...block, text: block.text + op.text };
    return next;
  }
  return blocks;
}
