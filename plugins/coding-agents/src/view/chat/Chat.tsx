/**
 * An agent's conversation in a pane: a strip that names the agent and switches it to
 * its own terminal, the conversation, and the message box. Where no agent is chosen
 * yet, or the chosen one cannot run, the choice is offered in the conversation's place.
 */

import { useEffect, useMemo, useState } from "react";

import type { Choices, Meta } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { Composer } from "./Composer.tsx";
import { type Chat as ChatModel, type ChatActions, short, useChat } from "./store.ts";
import { type BlockTools, Transcript } from "./Transcript.tsx";

function Strip({ meta, actions }: { meta: Meta; actions: ChatActions }) {
  const [menu, setMenu] = useState(false);
  const canTerminal = meta.agent?.canTerminal === true;
  return (
    <div className="ca-strip">
      <span className="ca-agent">{meta.agent?.label ?? "Agent"}</span>
      {meta.title ? <span className="ca-title ca-muted">{meta.title}</span> : null}
      <span className="ca-grow" />
      <div className="ca-seg ca-skin" role="group" aria-label="Show the agent as">
        <button
          type="button"
          aria-pressed={false}
          disabled={!canTerminal || meta.phase === "working"}
          onClick={actions.toTerminal}
          title={
            meta.phase === "working"
              ? "Stop the agent, or wait for it, before switching"
              : "Show this agent as its own terminal program, going on with this conversation where it can"
          }
        >
          Terminal
        </button>
        <button type="button" aria-pressed={true}>
          Chat
        </button>
      </div>
      <div className="ca-menu-anchor">
        <button type="button" className="ca-ibtn" aria-label="More" aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <Icon name="gear" size={14} />
        </button>
        {menu ? (
          <div className="ca-pop ca-drop" role="menu" onMouseLeave={() => setMenu(false)}>
            <button
              type="button"
              className="ca-mi"
              role="menuitem"
              disabled={meta.phase === "working" || !meta.agent}
              onClick={() => {
                setMenu(false);
                actions.restart(true);
              }}
            >
              <span className="ca-mic">
                <Icon name="plus" />
              </span>
              New conversation
            </button>
            <button
              type="button"
              className="ca-mi"
              role="menuitem"
              disabled={!meta.agent}
              onClick={() => {
                setMenu(false);
                actions.restart(false);
              }}
            >
              <span className="ca-mic">
                <Icon name="refresh" />
              </span>
              Start the agent again
            </button>
            <hr className="ca-hr" />
            <button
              type="button"
              className="ca-mi"
              role="menuitem"
              onClick={() => {
                setMenu(false);
                actions.settings();
              }}
            >
              <span className="ca-mic">
                <Icon name="gear" />
              </span>
              Agents, profiles and defaults
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** The agents and profiles a conversation can be started with. */
function Choose({ choices, meta, actions }: { choices: Choices; meta: Meta; actions: ChatActions }) {
  const problem = meta.problem;
  return (
    <div className="ca-choose">
      {problem ? (
        <div className="ca-problem" role="alert">
          <div className="ca-problem-what">{problem.message}</div>
          {problem.hint ? <pre className="ca-problem-hint">{problem.hint}</pre> : null}
          <div className="ca-problem-acts">
            <button type="button" className="ca-btn primary" onClick={() => actions.restart(false)}>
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
                  {profile.notes ? ` · ${profile.notes}` : ""}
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

function Busy({ since, used, onStop }: { since: number; used: number | undefined; onStop(): void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <div className="ca-busy" role="status">
      <span className="ca-star" aria-hidden="true">
        ✻
      </span>
      <span className="ca-shim">Working…</span>
      <span className="ca-muted">
        {Math.max(0, Math.round((now - since) / 1000))}s{used !== undefined ? ` · ${short(used)} tokens in context` : ""}
      </span>
      <button type="button" className="ca-ibtn ca-stop" onClick={onStop}>
        Stop <span className="ca-kbd">esc</span>
      </button>
    </div>
  );
}

function Loaded({ chat, actions, copied, toast, draft, setDraft }: { chat: ChatModel; actions: ChatActions; copied: string | null; toast: string | null; draft: string; setDraft(text: string): void }) {
  const [layout, setLayout] = useState(chat.prefs.diffLayout);
  const [focusKey, setFocusKey] = useState(0);
  const { meta } = chat;

  const tools = useMemo<BlockTools>(
    () => ({
      layout,
      setLayout,
      copied,
      copy: actions.copy,
      open: actions.open,
      actions,
      showThinking: chat.prefs.showThinking,
      quote: (text) => {
        const quoted = text
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n");
        setDraft(draft.trim() === "" ? `${quoted}\n\n` : `${draft.replace(/\s+$/, "")}\n\n${quoted}\n\n`);
        setFocusKey((key) => key + 1);
      },
    }),
    [layout, copied, actions, chat.prefs.showThinking, draft, setDraft],
  );

  const choosing = meta.phase === "choose" || (meta.phase === "stopped" && meta.problem !== undefined);
  return (
    <div className="ca">
      <Strip meta={meta} actions={actions} />
      {choosing && chat.blocks.length === 0 ? (
        <div className="ca-scroll-wrap">
          <div className="ca-scroll">
            <Choose choices={chat.choices} meta={meta} actions={actions} />
          </div>
        </div>
      ) : (
        <>
          <Transcript blocks={chat.blocks} tools={tools} working={meta.phase === "working"} />
          {choosing && meta.problem ? (
            <div className="ca-problem ca-problem-inline" role="alert">
              <div className="ca-problem-what">{meta.problem.message}</div>
              {meta.problem.hint ? <pre className="ca-problem-hint">{meta.problem.hint}</pre> : null}
              <div className="ca-problem-acts">
                <button type="button" className="ca-btn primary" onClick={() => actions.restart(false)}>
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
      {meta.phase === "working" && meta.since !== undefined ? <Busy since={meta.since} used={meta.usage?.used} onStop={actions.cancel} /> : null}
      {meta.phase === "starting" ? (
        <div className="ca-busy" role="status">
          <span className="ca-shim">Starting {meta.agent?.label ?? "the agent"}…</span>
        </div>
      ) : null}
      {meta.agent ? <Composer meta={meta} actions={actions} draft={draft} setDraft={setDraft} focusKey={focusKey} /> : null}
      {toast ? (
        <div className="ca-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

export function ChatView() {
  const { chat, failed, actions, copied, toast, draft, setDraft } = useChat();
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
  return <Loaded chat={chat} actions={actions} copied={copied} toast={toast} draft={draft} setDraft={setDraft} />;
}
