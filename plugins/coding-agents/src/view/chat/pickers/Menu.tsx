/**
 * What the message box's menus are made of: the box that sits above the message box
 * and closes when something else is pressed, a list to pick one of, and an agent's own
 * options.
 */

import { type ReactNode, useEffect, useRef } from "react";

import type { AgentOption, Mode } from "../../../shared.ts";
import { cx, Icon } from "../../common.tsx";

export function Menu({
  children,
  side,
  label,
  onClose,
  className,
  role = "menu",
  entered,
  leaving,
}: {
  children: ReactNode;
  side: "left" | "right";
  label: string;
  onClose(): void;
  className?: string;
  role?: "menu" | "dialog";
  /** It was opened with the pointer, and grows from what opened it. */
  entered?: boolean;
  /** It is on its way out. */
  leaving?: boolean;
}) {
  const element = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (element.current && target && !element.current.contains(target) && !target.closest("[data-pop]")) onClose();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [onClose]);
  return (
    <div
      ref={element}
      className={cx("ca-pop", side === "left" ? "ca-pl0" : "ca-pr0", entered && "in", leaving && "out", className)}
      role={role}
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented) {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </div>
  );
}

export function Radio({
  options,
  value,
  onPick,
}: {
  options: readonly Mode[];
  value: string | undefined;
  onPick(id: string): void;
}) {
  return (
    <>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className="ca-mi"
          role="menuitemradio"
          aria-checked={option.id === value}
          onClick={() => onPick(option.id)}
        >
          <span className="ca-mt">
            <span className="ca-ml">{option.name}</span>
            {option.description ? <span className="ca-d">{option.description}</span> : null}
          </span>
          <span className="ca-chk">{option.id === value ? <Icon name="check" /> : null}</span>
        </button>
      ))}
    </>
  );
}

/** The agent's own options: one that is on or off as a switch, one with values as a list. */
export function Options({ options, onSet }: { options: readonly AgentOption[]; onSet(id: string, value: string | boolean): void }) {
  return (
    <>
      {options.map((option, index) =>
        option.type === "boolean" ? (
          <button
            key={option.id}
            type="button"
            className="ca-mi"
            role="menuitemcheckbox"
            aria-checked={option.value === true}
            onClick={() => onSet(option.id, option.value !== true)}
          >
            <span className="ca-mt">
              <span className="ca-ml">{option.name}</span>
              {option.description ? <span className="ca-d">{option.description}</span> : null}
            </span>
            <span className="ca-switch" aria-hidden="true" />
          </button>
        ) : (
          <div key={option.id} role="group" aria-label={option.name}>
            {index > 0 ? <hr className="ca-hr" /> : null}
            <div className="ca-gh" title={option.description}>
              {option.name}
            </div>
            <Radio options={option.choices ?? []} value={typeof option.value === "string" ? option.value : undefined} onPick={(id) => onSet(option.id, id)} />
          </div>
        ),
      )}
    </>
  );
}

/** Moves the keyboard up and down the things of a menu that can be picked. */
export function rove(event: { key: string; currentTarget: HTMLElement; preventDefault(): void }): void {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button.ca-mi:not(:disabled)"));
  if (items.length === 0) return;
  event.preventDefault();
  const at = items.indexOf(document.activeElement as HTMLElement);
  const next = event.key === "ArrowDown" ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1;
  items[next]?.focus();
}
