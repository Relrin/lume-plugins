/**
 * An agent's conversation in a pane: the conversation and the message box. The switch to
 * the agent's own terminal and the settings are in the pane's header, with the pane's own
 * buttons, where the plugin's code puts them. Where no agent is chosen yet, or the chosen
 * one cannot run, the choice is offered in the conversation's place.
 */

import { type CSSProperties, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Block, Choices, Follow, Meta, PlanEntry, SignInMethod } from "../../shared.ts";
import { cx, Icon, Spinner } from "../common.tsx";
import { Composer } from "./Composer.tsx";
import { ContextMenu, isTyping, type Opened, rowsFor } from "./ContextMenu.tsx";
import { Sessions } from "./Sessions.tsx";
import { type Chat as ChatModel, type ChatActions, short, useChat } from "./store.ts";
import { type BlockTools, PlanSteps, stepsDone, Transcript } from "./Transcript.tsx";

/**
 * The ways to sign in to an agent that wants it. One the agent does itself is asked of
 * it; one done in a terminal says what it runs before it is run.
 */
function SignIn({ methods, actions }: { methods: readonly SignInMethod[]; actions: ChatActions }) {
  return (
    <div className="ca-signin">
      {methods.map((method) => (
        <div key={method.id} className="ca-signin-way">
          <div className="ca-signin-text">
            <span className="ca-signin-name">{method.name}</span>
            {method.description ? <span className="ca-d">{method.description}</span> : null}
            {method.kind === "terminal" && method.runs ? (
              <span className="ca-d">
                Runs <code className="ca-mono">{method.runs}</code> in a terminal
                {method.sets && method.sets.length > 0 ? `, with ${method.sets.join(", ")} set` : ""}.
                {method.dropped && method.dropped.length > 0 ? ` Not set, though it asked: ${method.dropped.join(", ")}.` : ""}
              </span>
            ) : null}
          </div>
          <button type="button" className="ca-btn primary" onClick={() => actions.signIn(method.id)}>
            <Icon name={method.kind === "terminal" ? "terminal" : "key"} />
            Sign in
          </button>
        </div>
      ))}
    </div>
  );
}

/** The agents and profiles a conversation can be started with. */
function Choose({ choices, meta, actions }: { choices: Choices; meta: Meta; actions: ChatActions }) {
  const problem = meta.problem;
  const ways = problem?.auth?.methods ?? [];
  return (
    <div className="ca-choose">
      {problem ? (
        <div className="ca-problem" role="alert">
          <div className="ca-problem-what">{problem.message}</div>
          {problem.hint ? <pre className="ca-problem-hint">{problem.hint}</pre> : null}
          {ways.length > 0 ? <SignIn methods={ways} actions={actions} /> : null}
          <div className="ca-problem-acts">
            <button type="button" className={cx("ca-btn", ways.length === 0 && "primary")} onClick={() => actions.restart(false)}>
              Try again
            </button>
            {meta.agent?.canTerminal ? (
              <button type="button" className="ca-btn" onClick={actions.toTerminal}>
                <Icon name="terminal" />
                Use its terminal instead
              </button>
            ) : null}
            <button type="button" className="ca-btn" onClick={actions.settings}>
              Settings
            </button>
          </div>
        </div>
      ) : (
        <div className="ca-choose-head">Start a session with</div>
      )}
      {choices.profiles.length > 0 ? (
        <>
          <div className="ca-gh">Profiles</div>
          <div className="ca-choices">
            {choices.profiles.map((profile) => (
              <button key={profile.id} type="button" className="ca-choice" onClick={() => actions.choose(undefined, profile.id)}>
                <span className="ca-choice-name">{profile.name}</span>
                <span className="ca-d">
                  {choices.agents.find((agent) => agent.id === profile.agent)?.label ?? profile.agent}
                  {profile.model ? ` · ${profile.model}` : ""}
                </span>
              </button>
            ))}
          </div>
        </>
      ) : null}
      <div className="ca-gh">{problem ? "Or another agent" : "Agents"}</div>
      <div className="ca-choices">
        {choices.agents.map((agent) => (
          <button key={agent.id} type="button" className={cx("ca-choice", !agent.found.acp && "ca-faint")} onClick={() => actions.choose(agent.id, undefined)}>
            <span className="ca-choice-name">{agent.label}</span>
            <span className="ca-d">
              {agent.found.acp
                ? "Ready"
                : agent.found.unknown
                  ? "Not allowed to run yet"
                  : agent.found.tui
                    ? "Terminal only: the program that speaks for it was not found"
                    : "Not found on this machine"}
            </span>
          </button>
        ))}
        {choices.agents.length === 0 ? <div className="ca-muted">Every agent is turned off. Turn one on in the settings.</div> : null}
      </div>
    </div>
  );
}

/** The order the light goes round the edge of the loader's grid; its middle stays dark. */
const DRIVE = [0, 1, 2, 5, 8, 7, 6, 3];

/** A small grid with a light running round its edge: the agent is at work. */
export function Drive() {
  return (
    <span className="ca-drive" aria-hidden="true">
      {Array.from({ length: 9 }, (_, cell) =>
        cell === 4 ? <i key={cell} className="ca-drive-c" /> : <i key={cell} style={{ "--k": DRIVE.indexOf(cell) } as CSSProperties} />,
      )}
    </span>
  );
}

function Busy({ since, used, label }: { since: number; used: number | undefined; label: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="ca-busy" role="status">
      <Drive />
      <span className="ca-shim">{label}</span>
      <span className="ca-el">
        {(Math.max(0, now - since) / 1000).toFixed(1)}s{used !== undefined ? ` · ${short(used)} tokens in context` : ""}
      </span>
    </div>
  );
}

/** How many of a plan's steps the dock shows at once. */
const DOCK_STEPS = 5;

/**
 * The plan the agent is working through, above the message box while it works: how far
 * it got, and the steps round the one under way. It folds to the step under way.
 */
function DockPlan({ entries, working }: { entries: readonly PlanEntry[]; working: boolean }) {
  const [open, setOpen] = useState(true);
  const done = stepsDone(entries);
  let at = entries.findIndex((entry) => entry.status === "in_progress");
  if (at < 0) at = Math.max(0, done - 1);
  // One finished step stays in sight above the one under way.
  const from = Math.max(0, Math.min(at - 1, entries.length - DOCK_STEPS));
  const to = Math.min(entries.length, from + DOCK_STEPS);
  const current = entries[at];
  return (
    <div className="ca-dwrap">
      <div className={cx("ca-dplan", open && "open")} role="region" aria-label="Plan progress">
        <button type="button" className="ca-dph" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="ca-muted ca-flex">
            <Icon name="route" size={14} />
          </span>
          <span className="ca-plant">Plan</span>
          <span className={cx("ca-dcur", open && "hide")}>
            <span className={cx(working && "ca-shim")}>{current?.content ?? ""}</span>
          </span>
          <span className="ca-pland">
            {done} of {entries.length}
          </span>
          <span className="ca-fcv">
            <Icon name="chevron-right" size={12} strokeWidth={2.2} />
          </span>
        </button>
        <div className="ca-pbar">
          <i style={{ transform: `scaleX(${entries.length === 0 ? 0 : done / entries.length})` }} />
        </div>
        <div className="ca-fold">
          <div>
            <PlanSteps entries={entries} working={working} from={from} to={to} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The plan to follow above the message box: one with steps left while the agent works. */
function planToDock(blocks: readonly Block[], working: boolean): readonly PlanEntry[] | null {
  if (!working) return null;
  const plan = blocks.find((block): block is Extract<Block, { t: "plan" }> => block.t === "plan");
  if (!plan || plan.entries.length === 0 || stepsDone(plan.entries) === plan.entries.length) return null;
  return plan.entries;
}

/** How long a closing popover takes to shrink away. */
const LEAVE_MS = 120;

function stillMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * In the message box's place, while the chat follows a session that a terminal has: what
 * the agent there is doing, the way to its tab, and taking the session over. Once the
 * terminal let go of it, the chat can go on with it.
 */
function FollowBar({ follow, actions }: { follow: Follow; actions: ChatActions }) {
  const where = follow.title ? `the terminal “${follow.title}”` : "the agent's terminal";
  const state = follow.ended ? "ended" : follow.waiting ? "waiting" : follow.busy ? "busy" : "idle";
  return (
    <div className="ca-cwrap">
      <div className={cx("ca-card", "ca-fb", state)} role="status">
        <div className="ca-fbr">
          <span className="ca-fbi" aria-hidden="true">
            {state === "busy" ? <Spinner size={13} /> : <span className="ca-fbdot" />}
          </span>
          <span className="ca-fbt">
            <span className="ca-fbh">{follow.ended ? "The terminal let go of this session" : `Following ${where}`}</span>
            <span className="ca-d">
              {follow.ended
                ? "Go on with it here, from where it was left."
                : state === "waiting"
                  ? "It waits for you there."
                  : state === "busy"
                    ? "Working… what it does shows here as it happens."
                    : "Read-only here: say something in its tab, or take the session over."}
            </span>
          </span>
          <span className="ca-fba">
            {!follow.ended && follow.pane !== undefined ? (
              <button type="button" className={cx("ca-btn", state === "waiting" && "primary")} onClick={() => actions.goTo(follow.pane as string)}>
                <Icon name="terminal" />
                Go to its tab
              </button>
            ) : null}
            {follow.ended ? (
              <button type="button" className="ca-btn primary" onClick={actions.continueHere}>
                Continue here
              </button>
            ) : (
              <button type="button" className="ca-btn" onClick={actions.takeOver}>
                Take over
              </button>
            )}
          </span>
        </div>
        {follow.problem ? <div className="ca-fbp">{follow.problem}</div> : null}
      </div>
    </div>
  );
}

function Loaded({
  chat,
  actions,
  copied,
  toast,
  draft,
  setDraft,
  sessionsAsked,
}: {
  chat: ChatModel;
  actions: ChatActions;
  copied: string | null;
  toast: string | null;
  draft: string;
  setDraft(text: string): void;
  sessionsAsked: number;
}) {
  const [layout, setLayout] = useState(chat.prefs.diffLayout);
  const [focusKey, setFocusKey] = useState(0);
  const { meta } = chat;
  const [browsing, setBrowsing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<number | undefined>(undefined);

  const closeSessions = useCallback(() => {
    window.clearTimeout(leaveTimer.current);
    if (stillMotion()) {
      setBrowsing(false);
      return;
    }
    setLeaving(true);
    leaveTimer.current = window.setTimeout(() => {
      setBrowsing(false);
      setLeaving(false);
    }, LEAVE_MS);
  }, []);

  // Each press of the button in the pane's header opens the sessions, or closes them.
  const pressed = useRef(sessionsAsked);
  useEffect(() => {
    if (sessionsAsked === pressed.current) return;
    pressed.current = sessionsAsked;
    if (browsing && !leaving) {
      closeSessions();
      return;
    }
    window.clearTimeout(leaveTimer.current);
    setLeaving(false);
    setBrowsing(true);
  }, [sessionsAsked, browsing, leaving, closeSessions]);

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  // Quoting reads the draft as it is when pressed: with the draft itself among the tools'
  // inputs, every key typed would draw the whole conversation again.
  const draftNow = useRef(draft);
  draftNow.current = draft;
  const tools = useMemo<BlockTools>(
    () => ({
      layout,
      setLayout,
      copied,
      copy: actions.copy,
      open: actions.open,
      actions,
      quote: (text) => {
        const quoted = text
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
        const before = draftNow.current;
        setDraft(before.trim() === "" ? `${quoted}\n\n` : `${before.replace(/\s+$/, "")}\n\n${quoted}\n\n`);
        setFocusKey((key) => key + 1);
      },
    }),
    [layout, copied, actions, setDraft],
  );

  const [menu, setMenu] = useState<Opened | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenu = (target: Element | null, x: number, y: number, keyed: boolean) => {
    const root = document.querySelector(".ca-tx");
    const rows = rowsFor(target, root, chat.blocks, {
      copy: (text) => actions.copy(text, "menu"),
      quote: tools.quote,
      open: actions.open,
    });
    setMenu(rows.length > 0 ? { x, y, rows, keyed } : null);
  };
  const context = (event: MouseEvent) => {
    // A field the user types in keeps the system's menu, with its cut and paste.
    if (isTyping(event.target)) return;
    event.preventDefault();
    openMenu(event.target as Element, event.clientX, event.clientY, false);
  };
  const menuKey = (event: KeyboardEvent) => {
    if (isTyping(event.target) || !(event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey))) return;
    event.preventDefault();
    // From the keyboard it opens at the selection, or else at what has the keyboard.
    const selection = window.getSelection();
    const box =
      selection && selection.rangeCount > 0 && !selection.isCollapsed
        ? selection.getRangeAt(0).getBoundingClientRect()
        : (event.target as Element).getBoundingClientRect();
    openMenu(event.target as Element, box.left + 8, box.bottom, true);
  };

  const choosing = meta.phase === "choose" || (meta.phase === "stopped" && meta.problem !== undefined);
  const working = meta.phase === "working";
  const docked = useMemo(() => planToDock(chat.blocks, working), [chat.blocks, working]);
  return (
    <div className="ca" onContextMenu={context} onKeyDown={menuKey}>
      {choosing && chat.blocks.length === 0 ? (
        <div className="ca-scroll-wrap">
          <div className="ca-scroll">
            <Choose choices={chat.choices} meta={meta} actions={actions} />
          </div>
        </div>
      ) : (
        <>
          <Transcript blocks={chat.blocks} tools={tools} working={working} planDocked={docked !== null} />
          {choosing && meta.problem ? (
            <div className="ca-problem ca-problem-inline" role="alert">
              <div className="ca-problem-what">{meta.problem.message}</div>
              {meta.problem.hint ? <pre className="ca-problem-hint">{meta.problem.hint}</pre> : null}
              {meta.problem.auth ? <SignIn methods={meta.problem.auth.methods} actions={actions} /> : null}
              <div className="ca-problem-acts">
                <button type="button" className={cx("ca-btn", !meta.problem.auth && "primary")} onClick={() => actions.restart(false)}>
                  Start the agent again
                </button>
                <button type="button" className="ca-btn" onClick={actions.settings}>
                  Settings
                </button>
              </div>
            </div>
          ) : null}
        </>
      )}
      {working && meta.since !== undefined ? <Busy since={meta.since} used={meta.usage?.used} label="Working…" /> : null}
      {meta.phase === "starting" ? (
        <div className="ca-busy" role="status">
          <Drive />
          <span className="ca-shim">Starting {meta.agent?.label ?? "the agent"}…</span>
        </div>
      ) : null}
      {docked ? <DockPlan entries={docked} working={working} /> : null}
      {meta.agent && meta.follow ? <FollowBar follow={meta.follow} actions={actions} /> : null}
      {meta.agent && !meta.follow ? <Composer meta={meta} blocks={chat.blocks} actions={actions} draft={draft} setDraft={setDraft} focusKey={focusKey} warnedBefore={chat.prefs.autoWarned} /> : null}
      {browsing ? <Sessions meta={meta} actions={actions} onClose={closeSessions} entered={!stillMotion()} leaving={leaving} /> : null}
      {toast ? (
        <div className="ca-toast" role="status">
          {toast}
        </div>
      ) : null}
      {menu ? <ContextMenu opened={menu} onClose={closeMenu} /> : null}
    </div>
  );
}

export function ChatView() {
  const { chat, failed, actions, copied, toast, draft, setDraft, sessionsAsked } = useChat();
  if (failed !== null) {
    return (
      <div className="ca ca-failed" role="alert">
        <p>The conversation could not be opened: {failed}</p>
        <button type="button" className="ca-btn" onClick={actions.reload}>
          Try again
        </button>
      </div>
    );
  }
  if (chat === null) return <div className="ca" aria-busy="true" />;
  return <Loaded chat={chat} actions={actions} copied={copied} toast={toast} draft={draft} setDraft={setDraft} sessionsAsked={sessionsAsked} />;
}
