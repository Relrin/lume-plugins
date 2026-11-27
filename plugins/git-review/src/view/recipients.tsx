/**
 * Who a note can be sent to, as the views show it: the agent sessions that are open,
 * those in this repository first, and under them the new sessions that can be started
 * for a note. Each wears its agent's mark; one with no mark is known by a letter.
 */

import { type KeyboardEvent, useMemo } from "react";

import antigravity from "../../icons/brands/antigravity.svg?raw";
import claudeCode from "../../icons/brands/claude-code.svg?raw";
import codex from "../../icons/brands/codex.svg?raw";
import copilot from "../../icons/brands/copilot.svg?raw";
import cursor from "../../icons/brands/cursor.svg?raw";
import gemini from "../../icons/brands/gemini.svg?raw";
import goose from "../../icons/brands/goose.svg?raw";
import opencode from "../../icons/brands/opencode.svg?raw";
import qwen from "../../icons/brands/qwen.svg?raw";
import pi from "../../icons/pi.svg?raw";
import { baseName } from "../host/patch.ts";
import {
  defaultRecipient,
  inRepository,
  keyOf,
  labelOf,
  placeOfRepository,
  type Reach,
  reachable,
  startOf,
} from "../host/recipients.ts";
import type { Recipient, Snapshot } from "../shared.ts";
import { Icon } from "./icons.tsx";
import { useReview } from "./store.tsx";

/** The drawings, by the names the agents plugin knows its agents by. */
const MARKS: Readonly<Record<string, string>> = {
  claude: claudeCode,
  "claude-code": claudeCode,
  codex,
  gemini,
  copilot,
  cursor,
  qwen,
  goose,
  opencode,
  antigravity,
  pi,
};

/** An agent's mark, or the first letter of its name where it has none. */
export function AgentMark({ agent, label }: { agent: string | undefined; label: string }) {
  const drawing = MARKS[agent ?? ""] ?? MARKS[label.trim().toLowerCase()];
  if (drawing === undefined) {
    return (
      <span className="rv-mark" data-letter="true" aria-hidden="true">
        {label.trim().charAt(0).toUpperCase() || "?"}
      </span>
    );
  }
  // The drawings are the plugin's own files, read when it was built.
  return (
    <span className="rv-mark" aria-hidden="true" dangerouslySetInnerHTML={{ __html: drawing }} />
  );
}

/** One of those a note can be sent to. */
export interface Option {
  readonly key: string;
  readonly to: Recipient;
  readonly agent: string | undefined;
  /** The agent's own name, for its mark's letter. */
  readonly name: string;
  readonly label: string;
  readonly sub: string;
  readonly fresh: boolean;
}

export function reachOf(snapshot: Snapshot): Reach {
  return { sessions: snapshot.sessions, starts: snapshot.starts, jobs: snapshot.jobs };
}

/** Everyone a note can be sent to, in the order they are listed. */
export function optionsOf(snapshot: Snapshot): Option[] {
  const reach = reachOf(snapshot);
  const at = placeOfRepository(snapshot.repository);
  const session = (one: Snapshot["sessions"][number]): Option => {
    const to: Recipient = { kind: "session", pane: one.pane };
    const folder = one.place?.folder ?? one.cwd;
    const machine = one.place === undefined ? "" : ` on ${one.place.label}`;
    const where =
      folder === undefined
        ? one.place === undefined
          ? ""
          : `Session on ${one.place.label}`
        : `Session in ${baseName(folder)}${machine}`;
    const parts = [where, one.kind === "chat" ? "Chat" : "Terminal", one.busy ? "Working" : ""];
    return {
      key: keyOf(to),
      to,
      agent: one.agent,
      name: one.label,
      label: labelOf(to, reach),
      sub: parts.filter((part) => part !== "").join(" · "),
      fresh: false,
    };
  };
  const here = snapshot.sessions.filter((one) => inRepository(one, at));
  const others = snapshot.sessions.filter((one) => !inRepository(one, at));
  // The profile reviews are done with is the first of the new ones.
  const usual = snapshot.jobs.review?.profile;
  // A new session is started on this machine: none is offered for a repository elsewhere.
  const offered = at?.machine === undefined ? snapshot.starts : [];
  const starts = [...offered].sort(
    (a, b) =>
      Number(b.profile !== undefined && b.profile === usual) -
      Number(a.profile !== undefined && a.profile === usual),
  );
  return [
    ...here.map(session),
    ...others.map(session),
    ...starts.map((one): Option => {
      const to: Recipient =
        one.profile === undefined
          ? { kind: "new", agent: one.agent }
          : { kind: "new", profile: one.profile };
      return {
        key: keyOf(to),
        to,
        agent: one.agent,
        name: one.label,
        label: `New ${one.label} reviewer`,
        sub: "Starts a fresh session with this note",
        fresh: true,
      };
    }),
  ];
}

/** Whether a recipient that was chosen before can still be chosen. */
export function stillThere(to: Recipient, reach: Reach): boolean {
  return to.kind === "session" ? reachable(to, reach) : startOf(to, reach) !== undefined;
}

export interface Recipients {
  readonly reach: Reach;
  readonly options: readonly Option[];
  /** Who a note that names nobody goes to; none when there is nobody. */
  readonly usual: Recipient | null;
  /** Who a note goes to as things are: its own recipient, or the usual one if that is gone. */
  toOf(to: Recipient | undefined): Recipient | null;
  /** That recipient's option in the list, for its mark and its name. */
  optionOf(to: Recipient | null): Option | undefined;
}

export function useRecipients(): Recipients {
  const { snapshot } = useReview();
  return useMemo(() => {
    const reach = reachOf(snapshot);
    const options = optionsOf(snapshot);
    const usual = defaultRecipient(placeOfRepository(snapshot.repository), reach);
    return {
      reach,
      options,
      usual,
      toOf: (to) => (to !== undefined && stillThere(to, reach) ? to : usual),
      optionOf: (to) =>
        to === null ? undefined : options.find((option) => option.key === keyOf(to)),
    };
  }, [
    snapshot.sessions,
    snapshot.starts,
    snapshot.jobs,
    snapshot.repository?.root,
    snapshot.repository?.machine,
  ]);
}

/** The button that says who gets a note, and opens the list of those who can. */
export function RecipientButton({
  option,
  open,
  onToggle,
  small,
}: {
  option: Option | undefined;
  open: boolean;
  onToggle: () => void;
  small?: boolean;
}) {
  return (
    <button
      type="button"
      className="rv-tobtn"
      data-on={open}
      data-small={small === true}
      aria-expanded={open}
      aria-haspopup="listbox"
      title="Who gets this note"
      onClick={onToggle}
    >
      {option === undefined ? (
        <span className="rv-tobtn-l">Choose who gets it</span>
      ) : (
        <>
          <AgentMark agent={option.agent} label={option.name} />
          <span className="rv-tobtn-l">{option.label}</span>
        </>
      )}
      <Icon name="chevron-down" size={11} weight={2.2} />
    </button>
  );
}

/** The list of those a note can be sent to. */
export function RecipientList({
  options,
  chosen,
  onPick,
  onClose,
}: {
  options: readonly Option[];
  chosen: string | null;
  onPick: (option: Option) => void;
  onClose: () => void;
}) {
  const firstFresh = options.findIndex((option) => option.fresh);
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const all = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("[role=option]")];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? at + 1 : at - 1;
    all[(next + all.length) % all.length]?.focus();
  };
  return (
    <div className="rv-tolist" role="listbox" aria-label="Send this note to" onKeyDown={move}>
      {options.length === 0 && <div className="rv-tohead">No agent session is open.</div>}
      {options.map((option, at) => (
        <div key={option.key} className="rv-torow">
          {at === firstFresh && (
            <>
              {at > 0 && <div className="rv-hr" />}
              <div className="rv-tohead">Ask someone new</div>
            </>
          )}
          <button
            type="button"
            role="option"
            aria-selected={option.key === chosen}
            className="rv-toopt"
            data-on={option.key === chosen}
            onClick={() => onPick(option)}
          >
            <AgentMark agent={option.agent} label={option.name} />
            <span className="rv-tol">
              <span>{option.label}</span>
              <span className="rv-dim">{option.sub}</span>
            </span>
            {option.key === chosen && <Icon name="check" size={11} weight={2.8} />}
          </button>
        </div>
      ))}
    </div>
  );
}
