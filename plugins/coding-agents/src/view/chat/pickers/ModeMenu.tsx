/**
 * What the agent may do unasked: the button that shows the mode in force, drawn by what
 * the mode lets through, and the menu that changes it.
 */

import { useEffect, useRef } from "react";

import type { Mode, ModeKind } from "../../../shared.ts";
import { cx, Icon } from "../../common.tsx";
import { rove } from "./Menu.tsx";

/** The picture a kind of mode is known by. Its colour is the style sheet's. */
const PICTURES: Readonly<Record<ModeKind, string>> = {
  ask: "shield-check",
  edits: "check-check",
  plan: "route",
  auto: "wand-sparkles",
  other: "shield",
};

/** What the message box asks for under each kind of mode, where the agent runs. */
export const PLACEHOLDERS: Readonly<Partial<Record<ModeKind, string>>> = {
  ask: "Ask anything. Edits and commands are checked with you first",
  edits: "Describe a change. Edits apply right away",
  plan: "Describe what to plan. Nothing is changed",
  auto: "Describe a task. It runs without asking",
};

export function kindOf(mode: Mode | undefined): ModeKind {
  return mode?.kind ?? "other";
}

export function ModeIcon({ mode, size = 15 }: { mode: Mode | undefined; size?: number }) {
  const kind = kindOf(mode);
  return (
    <span className="ca-modei" data-kind={kind}>
      <Icon name={PICTURES[kind]} size={size} />
    </span>
  );
}

/** The rows of the mode menu. The keyboard starts on the mode in force. */
export function ModeMenu({ modes, value, onPick }: { modes: readonly Mode[]; value: string | undefined; onPick(id: string): void }) {
  const list = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const checked = list.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? list.current?.querySelector<HTMLElement>("button");
    checked?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <div ref={list} onKeyDown={rove}>
        {modes.map((mode) => (
          <button
            key={mode.id}
            type="button"
            className={cx("ca-mi", "ca-mrow")}
            role="menuitemradio"
            aria-checked={mode.id === value}
            onClick={() => onPick(mode.id)}
          >
            <ModeIcon mode={mode} size={14} />
            <span className="ca-mt">
              <span className="ca-ml">{mode.name}</span>
              {mode.description ? <span className="ca-d">{mode.description}</span> : null}
            </span>
            <span className="ca-chk">{mode.id === value ? <Icon name="check" /> : null}</span>
          </button>
        ))}
      </div>
      {modes.length > 1 ? (
        <div className="ca-mfoot">
          <span className="ca-kbd">shift+tab</span> cycles modes from the message box
        </div>
      ) : null}
    </>
  );
}
