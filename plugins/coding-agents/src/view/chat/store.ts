/**
 * A chat view's copy of its conversation: asked for whole when the view starts, and
 * kept up with the changes the plugin's code sends after that.
 */

import { useHostEvent, useView } from "@lume/plugin-kit";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { applyOp } from "../../host/conversation.ts";
import {
  type Block,
  CALLS,
  type ChatEvent,
  type ChatSnapshot,
  type ChatState,
  type Choices,
  EVENTS,
  type Meta,
  type OpenHow,
  type Prefs,
  type SendArgs,
  type SessionPage,
  type SessionRow,
  type SessionScope,
} from "../../shared.ts";
import { said } from "../common.tsx";

export interface Chat {
  readonly chat: string;
  readonly meta: Meta;
  readonly blocks: readonly Block[];
  readonly choices: Choices;
  readonly prefs: Prefs;
}

export interface ChatActions {
  send(args: SendArgs): Promise<boolean>;
  cancel(): void;
  permit(block: string, option: string): void;
  set(what: "mode" | "model" | "effort", value: string): void;
  /** Sets one of the agent's other options, by its id. */
  setOption(id: string, value: string | boolean): void;
  /** Signs in to the agent by one of the ways it named. */
  signIn(method: string): void;
  choose(agent: string | undefined, profile: string | undefined): void;
  restart(fresh: boolean): void;
  toTerminal(): void;
  copy(text: string, what: string): void;
  open(path: string): void;
  settings(): void;
  reload(): void;
  /** Says something went wrong, for a moment. */
  tell(message: string): void;
  /** One page of the agent's sessions; a failure is the caller's to show. */
  sessions(scope: SessionScope, cursor?: string): Promise<SessionPage>;
  /**
   * Opens one of the agent's sessions in this view: in its chat's place, from the chat
   * that has it, or followed. `stop` lets a turn under way be stopped for it.
   */
  openPast(row: SessionRow, how: OpenHow, stop: boolean): Promise<void>;
  /** Brings the pane that has a session to the front. */
  goTo(pane: string): void;
  /** Ends the terminal whose session the chat follows, and goes on with it here. */
  takeOver(): void;
  /** Goes on here with a followed session that no terminal has any more. */
  continueHere(): void;
  /** Puts away the warning about a mode that asks nothing, for good. */
  autoWarned(): void;
}

export function useChat(): {
  chat: Chat | null;
  failed: string | null;
  actions: ChatActions;
  copied: string | null;
  toast: string | null;
  draft: string;
  setDraft(text: string): void;
  /** Counts the presses of the button in the pane's header that shows the sessions. */
  sessionsAsked: number;
} {
  const view = useView();
  const [chat, setChat] = useState<Chat | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [sessionsAsked, setSessionsAsked] = useState(0);
  const kept = useRef<ChatState>((view.state.get() as ChatState | null) ?? {});
  const [draft, setDraftText] = useState(kept.current.draft ?? "");
  const id = useRef<string | null>(null);
  /** Changes that came before the conversation itself did. */
  const early = useRef<ChatEvent[]>([]);
  const timers = useRef<{ copied?: number; toast?: number; draft?: number }>({});

  const keep = useCallback(
    (patch: Partial<ChatState>) => {
      kept.current = { ...kept.current, ...patch };
      view.state.set(kept.current as never);
    },
    [view],
  );

  const tell = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(timers.current.toast);
    timers.current.toast = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const load = useCallback(() => {
    setFailed(null);
    id.current = null;
    early.current = [];
    view.host.call<ChatSnapshot>(CALLS.open, kept.current as never).then(
      (snapshot) => {
        id.current = snapshot.chat;
        // A change can overtake the answer it follows: it is applied on top of it.
        let { blocks, meta } = snapshot;
        for (const event of early.current) {
          if (event.chat !== snapshot.chat) continue;
          for (const op of event.ops) {
            if (op.o === "meta") meta = op.meta;
            else blocks = applyOp(blocks, op);
          }
        }
        early.current = [];
        setChat({ ...snapshot, blocks, meta });
      },
      (error: unknown) => setFailed(said(error)),
    );
  }, [view]);

  useEffect(load, [load]);

  useHostEvent<ChatEvent>(EVENTS.chat, (event) => {
    if (id.current === null) {
      early.current.push(event);
      return;
    }
    if (event.chat !== id.current) return;
    setChat((current) => {
      if (current === null) return current;
      let { blocks, meta } = current;
      for (const op of event.ops) {
        if (op.o === "meta") meta = op.meta;
        else blocks = applyOp(blocks, op);
      }
      return { ...current, blocks, meta };
    });
  });

  useHostEvent(EVENTS.sessions, () => setSessionsAsked((count) => count + 1));

  // What the view would need to find its conversation again is kept as it changes.
  const agent = chat?.meta.agent?.id;
  const session = chat?.meta.session;
  const cwd = chat?.meta.cwd;
  const chatId = chat?.chat;
  useEffect(() => {
    if (chatId === undefined) return;
    keep({
      chat: chatId,
      ...(agent !== undefined ? { agent } : {}),
      ...(cwd !== undefined ? { cwd } : {}),
      ...(session !== undefined ? { session } : {}),
      fromTerminal: false,
    });
  }, [keep, chatId, agent, session, cwd]);

  const setDraft = useCallback(
    (text: string) => {
      setDraftText(text);
      window.clearTimeout(timers.current.draft);
      timers.current.draft = window.setTimeout(() => keep({ draft: text.slice(0, 8000) }), 500);
    },
    [keep],
  );

  const actions = useMemo<ChatActions>(() => {
    const call = (name: string, args?: unknown) =>
      view.host.call(name, args as never).catch((error: unknown) => {
        tell(said(error));
        throw error;
      });
    const quiet = (name: string, args?: unknown) => void call(name, args).catch(() => {});
    return {
      send: (args) =>
        call(CALLS.send, args).then(
          () => true,
          () => false,
        ),
      cancel: () => quiet(CALLS.cancel),
      permit: (block, option) => quiet(CALLS.permit, { block, option }),
      set: (what, value) =>
        quiet(what === "mode" ? CALLS.setMode : what === "model" ? CALLS.setModel : CALLS.setEffort, { value }),
      setOption: (option, value) => quiet(CALLS.setOption, { id: option, value }),
      signIn: (method) => quiet(CALLS.signIn, { method }),
      choose: (chosen, profile) => {
        keep({ ...(chosen !== undefined ? { agent: chosen } : {}), ...(profile !== undefined ? { profile } : {}) });
        quiet(CALLS.choose, { agent: chosen, profile });
      },
      restart: (fresh) => quiet(CALLS.restart, { fresh }),
      toTerminal: () => quiet(CALLS.toTerminal),
      copy: (text, what) => {
        void call(CALLS.copy, { text }).then(
          () => {
            setCopied(what);
            window.clearTimeout(timers.current.copied);
            timers.current.copied = window.setTimeout(() => setCopied(null), 1200);
          },
          () => {},
        );
      },
      open: (path) => quiet(CALLS.openPath, { path }),
      settings: () => quiet(CALLS.openSettings),
      reload: load,
      tell,
      sessions: (scope, cursor) =>
        view.host.call<SessionPage>(CALLS.sessions, { scope, ...(cursor !== undefined ? { cursor } : {}) } as never),
      openPast: async (row, how, stop) => {
        const opened = await view.host.call<{ chat?: string }>(CALLS.openPast, {
          session: row.id,
          cwd: row.cwd,
          how,
          stop,
        } as never);
        if (opened?.chat === undefined || opened.chat === id.current) return;
        // Another chat shows the session: the view goes to it, and keeps it from now on.
        keep({ chat: opened.chat, session: row.id, cwd: row.cwd, fromTerminal: false });
        load();
      },
      goTo: (pane) => quiet(CALLS.goTo, { pane }),
      takeOver: () => quiet(CALLS.takeOver),
      continueHere: () => quiet(CALLS.continueHere),
      autoWarned: () => quiet(CALLS.autoWarned),
    };
  }, [view, keep, load, tell]);

  return { chat, failed, actions, copied, toast, draft, setDraft, sessionsAsked };
}

/** How many of something, in the short form a narrow header takes: 61.4k, 1.2M. */
export function short(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count % 1_000_000 === 0 ? 0 : 1)}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 100_000 ? 0 : 1).replace(/\.0$/, "")}k`;
  return String(count);
}

/** A length of time as people say it of a tool: 180 ms, 2.4 s, 1 m 05 s. */
export function took(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} m ${String(seconds % 60).padStart(2, "0")} s`;
}
