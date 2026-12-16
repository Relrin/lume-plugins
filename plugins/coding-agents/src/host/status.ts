/**
 * How each agent session stands, as other plugins are told it: waiting on the user,
 * working, done with a result the user has not looked at, or idle. Nothing here calls
 * anything: it is given what the conversations and the terminals said, and when.
 */

import type { Block, Phase } from "../shared.ts";

/** How an agent session stands. */
export type SessionState = "wait" | "work" | "done" | "idle";

/** A program's own word on its work, as the terminal's status report gave it. */
export interface ProgramStatus {
  readonly state: "idle" | "working" | "done" | "blocked" | "error";
  readonly since: number;
}

/** A subagent an agent started, as it is told. */
export interface SubSession {
  readonly key: string;
  readonly title: string;
  readonly state: "work" | "done";
  readonly since: number;
  /** The files the subagent changed, where the agent says which tools ran under it. */
  readonly touched: readonly string[];
}

/** The most paths told of one session. */
export const TOUCHED_MAX = 500;

/** The kinds of tool that change files. */
const CHANGES = new Set(["edit", "delete", "move"]);

/**
 * How a conversation stands.
 * - Before its agent runs: idle.
 * - In a turn: waiting while a question to the user is open, else working.
 * - After a turn the user has not looked at since: done. Otherwise idle.
 */
export function chatState(phase: Phase, questions: number, turnEndedAt: number | undefined, seenAt: number | undefined): SessionState {
  if (phase === "working") return questions > 0 ? "wait" : "work";
  if (phase === "choose" || phase === "starting") return "idle";
  return unseen(turnEndedAt, seenAt) ? "done" : "idle";
}

/**
 * How an agent in a terminal stands, by what its program said and the bell.
 * - Working: work. Blocked, or a bell rung since the user last looked: wait.
 * - Done or failed, and not looked at since: done. Anything else: idle.
 */
export function terminalState(
  status: ProgramStatus | undefined,
  bellAt: number | undefined,
  seenAt: number | undefined,
): { state: SessionState; since?: number } {
  if (status?.state === "blocked") return { state: "wait", since: status.since };
  if (unseen(bellAt, seenAt) && status?.state !== "working") return { state: "wait", ...(bellAt === undefined ? {} : { since: bellAt }) };
  if (status?.state === "working") return { state: "work", since: status.since };
  if ((status?.state === "done" || status?.state === "error") && unseen(status.since, seenAt)) {
    return { state: "done", since: status.since };
  }
  return { state: "idle" };
}

/**
 * What an agent's terminal title says of its work, for an agent that says it there and not
 * in a status report. Claude Code puts a mark before its title: one that turns (two half
 * circles, braille dots in older versions, `>` where it draws plain text) while it works,
 * and a star (`✳`, or `*`) while it waits for the user.
 */
export function titleWork(agent: string | undefined, title: string | undefined): "working" | "idle" | undefined {
  if (agent !== "claude" || title === undefined) return undefined;
  const mark = /^(\S) /u.exec(title)?.[1];
  if (mark === undefined) return undefined;
  if (/^[\u25D0-\u25D3\u2800-\u28FF>]$/u.test(mark)) return "working";
  if (mark === "\u2733" || mark === "*") return "idle";
  return undefined;
}

/**
 * The work of agents whose titles say it, as a status report would: working since the
 * title began to say so, and done from when it stopped, so that a turn that ended while
 * the user looked elsewhere is told as done.
 */
export class TitleWork {
  private readonly known = new Map<string, { working: boolean; since: number; worked: boolean }>();

  /** How a session stands by its title now; nothing where its title says nothing. */
  read(key: string, work: "working" | "idle" | undefined, now: number): ProgramStatus | undefined {
    if (work === undefined) return undefined;
    const working = work === "working";
    const before = this.known.get(key);
    const next =
      before === undefined
        ? { working, since: now, worked: false }
        : before.working === working
          ? before
          : { working, since: now, worked: before.worked || before.working };
    this.known.set(key, next);
    if (next.working) return { state: "working", since: next.since };
    return next.worked ? { state: "done", since: next.since } : { state: "idle", since: next.since };
  }

  /** Lets go of the sessions no longer listed. */
  keep(keys: Iterable<string>): void {
    const kept = new Set(keys);
    for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
  }
}

function unseen(at: number | undefined, seenAt: number | undefined): boolean {
  return at !== undefined && (seenAt === undefined || seenAt < at);
}

/** The files the tools of these blocks changed, each once, in the order first changed. */
function changed(blocks: readonly Block[], under?: string): string[] {
  const paths = new Set<string>();
  for (const block of blocks) {
    if (block.t !== "tool" || !CHANGES.has(block.kind)) continue;
    if (under !== undefined && block.parent !== under) continue;
    for (const place of block.locations) {
      if (paths.size >= TOUCHED_MAX) return [...paths];
      paths.add(place.path);
    }
  }
  return [...paths];
}

/** Every file the conversation's tools changed, its subagents' included. */
export function touchedOf(blocks: readonly Block[]): string[] {
  return changed(blocks);
}

/** The subagents a conversation's agent started, in the order they began. */
export function subsOf(blocks: readonly Block[]): SubSession[] {
  const subs: SubSession[] = [];
  for (const block of blocks) {
    if (block.t !== "tool" || block.sub === undefined) continue;
    const finished = block.status === "ok" || block.status === "fail";
    subs.push({
      key: block.id,
      title: block.title,
      state: finished ? "done" : "work",
      since: finished ? block.sub.at + (block.ms ?? 0) : block.sub.at,
      touched: changed(blocks, block.id),
    });
  }
  return subs;
}

/**
 * When each session came to the state it is in, for those whose state says no time of
 * its own: kept by key, and taken to be now the first time a state is seen.
 */
export class Since {
  private readonly known = new Map<string, { state: SessionState; since: number }>();

  of(key: string, state: SessionState, now: number, given?: number): number {
    const before = this.known.get(key);
    const since = given ?? (before?.state === state ? before.since : now);
    this.known.set(key, { state, since });
    return since;
  }

  /** Forgets the sessions that are not among these. */
  keep(keys: Iterable<string>): void {
    const kept = new Set(keys);
    for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
  }
}

/**
 * What each chat's tools changed, and its subagents, by the chat's key. A chat whose pane
 * is out of sight lets go of its conversation after a while; what it had changed is still
 * told from here, for as long as the chat is listed.
 */
export class LastWork {
  private readonly known = new Map<string, { subs: SubSession[]; touched: string[]; reply: string }>();

  /** From the conversation's blocks while it is there, else as it last had them. */
  of(key: string, blocks: readonly Block[] | null): { subs: SubSession[]; touched: string[] } {
    const { reply: _reply, ...work } = this.read(key, blocks);
    return work;
  }

  /** What the agent last said, from the blocks while they are there, else as it last was. */
  reply(key: string, blocks: readonly Block[] | null): string {
    return this.read(key, blocks).reply;
  }

  private read(key: string, blocks: readonly Block[] | null): { subs: SubSession[]; touched: string[]; reply: string } {
    if (blocks === null) return this.known.get(key) ?? { subs: [], touched: [], reply: "" };
    const work = { subs: subsOf(blocks), touched: touchedOf(blocks), reply: replyOf(blocks) };
    this.known.set(key, work);
    return work;
  }

  /** Lets go of the chats no longer listed. */
  keep(keys: Iterable<string>): void {
    const kept = new Set(keys);
    for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
  }
}

/** What the agent said in the last turn: its text after the user's last message, as it wrote it. */
export function replyOf(blocks: readonly Block[]): string {
  let start = 0;
  for (let at = blocks.length - 1; at >= 0; at -= 1) {
    if (blocks[at]?.t === "user") {
      start = at + 1;
      break;
    }
  }
  const said: string[] = [];
  for (const block of blocks.slice(start)) if (block.t === "text") said.push(block.md);
  return said.join("\n\n");
}
