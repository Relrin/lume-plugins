/**
 * What the sections of the settings page share: the page as they are handed it, and the
 * small controls.
 */

import { type ReactNode, useEffect, useState } from "react";

import type { Config, SettingsSnapshot, WorkspaceConfig } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import type { Scope } from "./model.ts";

/** The page, as each of its sections is handed it. */
export interface Page {
  readonly snapshot: SettingsSnapshot;
  readonly scope: Scope;
  readonly config: Config;
  /** What this workspace sets over the user's choices. */
  readonly here: WorkspaceConfig;
  /** The id the plugin is installed under. */
  readonly install: string;
  /** Keeps a whole configuration: what comes back from the plugin's code is shown. */
  save(next: Config): void;
  /** Keeps a part of what this workspace sets over the user's choices. */
  setHere(patch: Partial<WorkspaceConfig>): void;
  /** Says what was done, with a way to take it back where there is one. */
  say(text: string, undo?: () => void): void;
  copy(text: string, said?: string): void;
  /** Asks the user to let the plugin run a program. */
  allow(program: string): void;
  /** Asks the user to let the plugin run the agents' programs in a distribution of WSL. */
  allowOn(machine: string, label: string): void;
}

export interface Choice {
  readonly value: string;
  readonly label: string;
  readonly disabled?: boolean;
}

/** A choice of one, as the window's own lists of choices. */
export function Pick({
  value,
  options,
  onChange,
  label,
  width,
  disabled,
}: {
  value: string;
  options: readonly Choice[];
  onChange(value: string): void;
  label: string;
  width?: number;
  disabled?: boolean;
}) {
  return (
    <span className="cs-sel" ref={(element) => void (element && width !== undefined && (element.style.width = `${width}px`))}>
      <select value={value} aria-label={label} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value} disabled={option.disabled}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}

/** Something that opens downwards and shuts again, by its height. */
export function Reveal({ open, children }: { open: boolean; children: ReactNode }) {
  // What is shut is not drawn, once it has had time to shut.
  const [drawn, setDrawn] = useState(open);
  useEffect(() => {
    if (open) {
      setDrawn(true);
      return undefined;
    }
    const timer = setTimeout(() => setDrawn(false), 200);
    return () => clearTimeout(timer);
  }, [open]);
  // Opened on the frame after it is first drawn, so that it is seen to open.
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!open) {
      setOn(false);
      return undefined;
    }
    const frame = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(frame);
  }, [open]);
  return (
    <div className={cx("cs-reveal", on && "on")}>
      <div>{open || drawn ? children : null}</div>
    </div>
  );
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <span className={cx("cs-chev", open && "on")}>
      <Icon name="chevron" size={14} />
    </span>
  );
}

/** A button of a picture alone, named for those who cannot see it. */
export function IconButton({
  icon,
  label,
  onClick,
  small,
  pressed,
}: {
  icon: string;
  label: string;
  onClick(): void;
  small?: boolean;
  pressed?: boolean;
}) {
  return (
    <button type="button" className={cx("cs-ib", small && "sm")} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
      <Icon name={icon} size={13} />
    </button>
  );
}

/** A heading of a section, with what stands beside it. */
export function Section({ title, count, note, children }: { title: string; count?: number; note?: string; children?: ReactNode }) {
  return (
    <div className="cs-sec">
      <h2>{title}</h2>
      {count !== undefined ? <span className="n">{count}</span> : null}
      {note ? <p>{note}</p> : null}
      <span className="ca-grow" />
      {children}
    </div>
  );
}
