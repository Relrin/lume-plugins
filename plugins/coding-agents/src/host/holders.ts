/**
 * Which pane has each of an agent's sessions: a chat whose agent's program has it open,
 * or a terminal that runs the agent on it. A session is had by one program at a time;
 * where it is open, it is gone to or shown from there, and not opened a second time.
 *
 * Nothing here calls anything.
 */

import type { SessionHolder } from "../shared.ts";

/** A chat whose agent has a session open, or is opening it. */
export interface ChatHold {
  readonly chat: string;
  readonly agent: string;
  readonly session: string;
  /** The panes that show it. */
  readonly panes: readonly string[];
  readonly title?: string;
  /** It only shows a session a terminal has, and does not have it itself. */
  readonly follows: boolean;
}

/** A terminal that runs an agent on a session. */
export interface TerminalHold {
  readonly pane: string;
  readonly agent: string;
  readonly session: string;
  readonly title?: string;
  /** Its program said it is at work. */
  readonly busy?: boolean;
  /** Its program said it waits on the user. */
  readonly waiting?: boolean;
}

/**
 * The pane that has each of an agent's sessions, by the session. A terminal comes before
 * a chat: the chat is then the second copy. A chat that follows a session has nothing,
 * and `self` (the chat that asks) is left out.
 */
export function holdersOf(
  agent: string,
  chats: readonly ChatHold[],
  terminals: readonly TerminalHold[],
  self?: string,
): Map<string, SessionHolder> {
  const held = new Map<string, SessionHolder>();
  for (const one of chats) {
    if (one.agent !== agent || one.follows || one.chat === self || held.has(one.session)) continue;
    held.set(one.session, {
      kind: "chat",
      chat: one.chat,
      ...(one.panes[0] !== undefined ? { pane: one.panes[0] } : {}),
      ...(one.title ? { title: one.title } : {}),
    });
  }
  for (const one of terminals) {
    if (one.agent !== agent) continue;
    const before = held.get(one.session);
    if (before?.kind === "terminal") continue;
    held.set(one.session, { kind: "terminal", pane: one.pane, ...(one.title ? { title: one.title } : {}) });
  }
  return held;
}

/** Two panes on one session: the one that came to it later, and the one that had it. */
export interface Twice {
  readonly agent: string;
  readonly session: string;
  readonly pane: string;
  readonly other: string;
  readonly otherKind: "chat" | "terminal";
}

/**
 * The terminals that came to a session another pane already has: another terminal, or
 * a chat that has it itself. `since` says when each terminal came to its session; the
 * later of two is the second copy.
 */
export function twiceOpen(
  chats: readonly ChatHold[],
  terminals: readonly TerminalHold[],
  since: (pane: string) => number,
): Twice[] {
  const found: Twice[] = [];
  for (const one of terminals) {
    const otherTerminal = terminals.find(
      (other) =>
        other.pane !== one.pane &&
        other.agent === one.agent &&
        other.session === one.session &&
        (since(other.pane) < since(one.pane) || (since(other.pane) === since(one.pane) && other.pane < one.pane)),
    );
    if (otherTerminal) {
      found.push({ agent: one.agent, session: one.session, pane: one.pane, other: otherTerminal.pane, otherKind: "terminal" });
      continue;
    }
    const chat = chats.find((other) => !other.follows && other.agent === one.agent && other.session === one.session);
    const pane = chat?.panes[0];
    if (chat && pane !== undefined) {
      found.push({ agent: one.agent, session: one.session, pane: one.pane, other: pane, otherKind: "chat" });
    }
  }
  return found;
}
