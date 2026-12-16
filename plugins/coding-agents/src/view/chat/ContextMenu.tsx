/**
 * The conversation's own menu on a right press (or the menu key, or Shift+F10), in place
 * of the browser's, which offers nothing a chat needs. What it offers follows what was
 * pressed: the selection, a code block, a link, a message, a tool's row.
 *
 * Fields the user types in keep the system's own menu, with its cut and paste.
 */

import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { Block } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { asMarkdown, sourceAt } from "./asMarkdown.ts";
import { plainText } from "./Markdown.tsx";
import { outputLines } from "./output.ts";

export interface MenuEntry {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly hint?: string;
  readonly run: () => void;
}

export type MenuRow = MenuEntry | "separator";

export interface MenuWays {
  copy(text: string): void;
  quote(text: string): void;
  open(target: string): void;
}

/** Where the menu opens, and what it offers. */
export interface Opened {
  readonly x: number;
  readonly y: number;
  readonly rows: readonly MenuRow[];
  /** It was opened from the keyboard: its first row takes the keyboard. */
  readonly keyed: boolean;
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform);

/** Whether what was pressed is a field the user types in. */
export function isTyping(target: EventTarget | null): boolean {
  const element = target instanceof Element ? target : null;
  return element?.closest("textarea, input, select, [contenteditable=''], [contenteditable='true']") != null;
}

/** The text of what a tool gave, as one piece. */
function outputOf(block: Extract<Block, { t: "tool" }>): string {
  const shell = block.command !== undefined || block.kind === "execute";
  return block.parts
    .filter((part): part is Extract<typeof part, { p: "text" }> => part.p === "text")
    .map((part) => (shell ? outputLines(part.text) : part.text).replace(/\n$/, ""))
    .join("\n");
}

/**
 * The rows to offer for a press on `target`: what the selection can be made into first,
 * then what was pressed, then selecting everything.
 */
export function rowsFor(target: Element | null, root: Element | null, blocks: readonly Block[], ways: MenuWays): MenuRow[] {
  const groups: MenuEntry[][] = [];
  const selection = window.getSelection();
  const range = selection && selection.rangeCount > 0 && !selection.isCollapsed ? selection.getRangeAt(0) : null;
  const text = selection?.toString() ?? "";
  if (range && text.trim() !== "") {
    const inside = root !== null && root.contains(range.commonAncestorContainer);
    groups.push([
      { id: "copy", label: "Copy", icon: "copy", hint: MAC ? "⌘C" : "Ctrl+C", run: () => ways.copy(text) },
      {
        id: "copy-md",
        label: "Copy as Markdown",
        icon: "markdown",
        run: () => ways.copy(inside && root ? asMarkdown(root, range) : text),
      },
      {
        id: "quote",
        label: "Quote in reply",
        icon: "quote",
        run: () => {
          ways.quote(text.trim());
          selection?.removeAllRanges();
        },
      },
    ]);
  }

  const pressed: MenuEntry[] = [];
  const link = target?.closest(".ca-link");
  const href = link?.getAttribute("title");
  if (href) {
    pressed.push({ id: "open-link", label: /^https?:/i.test(href) ? "Open link" : "Open file", icon: "external", run: () => ways.open(href) });
    pressed.push({ id: "copy-link", label: /^https?:/i.test(href) ? "Copy link address" : "Copy path", icon: "link", run: () => ways.copy(href) });
  }
  const code = target ? sourceAt(target) : null;
  if (code) {
    pressed.push({ id: "copy-code", label: code.lang === "mermaid" ? "Copy diagram source" : "Copy code", icon: "copy", run: () => ways.copy(code.text) });
  }
  const id = target?.closest<HTMLElement>("[data-block]")?.dataset.block;
  const block = id === undefined ? undefined : blocks.find((one) => one.id === id);
  if (block?.t === "text" && !block.streaming) {
    pressed.push(
      { id: "copy-message-md", label: "Copy message as Markdown", icon: "markdown", run: () => ways.copy(block.md) },
      { id: "copy-message", label: "Copy message as plain text", icon: "copy", run: () => ways.copy(plainText(block.md)) },
      { id: "quote-message", label: "Quote message in reply", icon: "quote", run: () => ways.quote(plainText(block.md)) },
    );
  } else if (block?.t === "user" && block.text !== "") {
    pressed.push(
      { id: "copy-message", label: "Copy message", icon: "copy", run: () => ways.copy(block.text) },
      { id: "quote-message", label: "Quote message in reply", icon: "quote", run: () => ways.quote(block.text) },
    );
  } else if (block?.t === "think" && block.text !== "") {
    pressed.push({ id: "copy-thought", label: "Copy thinking", icon: "copy", run: () => ways.copy(block.text) });
  } else if (block?.t === "tool") {
    const given = block.command ?? block.input ?? block.title;
    const shell = block.command !== undefined || block.kind === "execute";
    pressed.push({
      id: "copy-input",
      label: shell ? "Copy command" : "Copy what it was given",
      icon: shell ? "terminal" : "copy",
      run: () => ways.copy(given),
    });
    const output = outputOf(block);
    if (output.trim() !== "") pressed.push({ id: "copy-output", label: "Copy output", icon: "copy", run: () => ways.copy(output) });
    const place = block.locations[0];
    if (place) pressed.push({ id: "copy-path", label: "Copy path", icon: "link", run: () => ways.copy(place.path) });
  } else if (block?.t === "note") {
    pressed.push({ id: "copy-note", label: "Copy", icon: "copy", run: () => ways.copy(block.text) });
  } else if (block?.t === "compact" && block.md !== "") {
    pressed.push({ id: "copy-summary", label: "Copy summary as Markdown", icon: "markdown", run: () => ways.copy(block.md) });
  }
  // What the selection already offers is not offered twice.
  const taken = new Set(groups.flat().map((entry) => entry.id));
  const fresh = pressed.filter((entry) => !taken.has(entry.id));
  if (fresh.length > 0) groups.push(fresh);

  if (root) {
    groups.push([
      {
        id: "select-all",
        label: "Select all",
        icon: "select",
        hint: MAC ? "⌘A" : "Ctrl+A",
        run: () => {
          const all = document.createRange();
          all.selectNodeContents(root);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(all);
        },
      },
    ]);
  }
  const rows: MenuRow[] = [];
  for (const group of groups) {
    if (rows.length > 0) rows.push("separator");
    rows.push(...group);
  }
  return rows;
}

/** The menu itself, at the press, kept inside the view. */
export function ContextMenu({ opened, onClose }: { opened: Opened; onClose(): void }) {
  const element = useRef<HTMLDivElement | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number; origin: string } | null>(null);

  useLayoutEffect(() => {
    const box = element.current;
    if (!box) return;
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const room = 4;
    // It opens to the right of and below the press, and turns where the view ends.
    const left = opened.x + width + room > window.innerWidth ? Math.max(room, opened.x - width) : opened.x;
    const top = opened.y + height + room > window.innerHeight ? Math.max(room, opened.y - height) : opened.y;
    setPlace({ left, top, origin: `${left < opened.x ? "100%" : "0"} ${top < opened.y ? "100%" : "0"}` });
  }, [opened]);

  // Once it is placed (a hidden box takes no keyboard) it takes the keyboard, so that the
  // arrows walk its rows; opened from the keyboard, its first row has it.
  const placed = place !== null;
  useLayoutEffect(() => {
    const box = element.current;
    if (!box || !placed) return;
    if (opened.keyed) box.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    else box.focus({ preventScroll: true });
  }, [placed, opened]);

  useEffect(() => {
    const away = (event: Event) => {
      if (event.target instanceof Node && element.current?.contains(event.target)) return;
      onClose();
    };
    const left = () => onClose();
    // Escape closes it wherever the keyboard is, before the chat hears it as "stop".
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", escape, true);
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("wheel", away, { capture: true, passive: true });
    window.addEventListener("blur", left);
    window.addEventListener("resize", left);
    return () => {
      document.removeEventListener("keydown", escape, true);
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("wheel", away, true);
      window.removeEventListener("blur", left);
      window.removeEventListener("resize", left);
    };
  }, [onClose]);

  const keys = (event: KeyboardEvent) => {
    const rows = [...(element.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const go = (to: number) => {
      event.preventDefault();
      rows[(to + rows.length) % rows.length]?.focus();
    };
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at < 0 ? rows.length - 1 : at - 1);
    else if (event.key === "Home") go(0);
    else if (event.key === "End") go(rows.length - 1);
    else if (event.key === "Tab") event.preventDefault();
  };

  return (
    <div
      ref={element}
      className={cx("ca-ctx", place !== null && "in")}
      role="menu"
      aria-label="Conversation"
      tabIndex={-1}
      style={place ? { left: place.left, top: place.top, transformOrigin: place.origin } : { left: opened.x, top: opened.y, visibility: "hidden" }}
      onKeyDown={keys}
      onContextMenu={(event) => event.preventDefault()}
    >
      {opened.rows.map((row, index) =>
        row === "separator" ? (
          <div key={`separator-${index}`} role="separator" className="ca-ctx-sep" />
        ) : (
          <button
            key={row.id}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className="ca-mi ca-ctx-mi"
            // The press must not move the selection the row works on.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => {
              onClose();
              row.run();
            }}
          >
            <span className="ca-ctx-ic">
              <Icon name={row.icon} />
            </span>
            <span className="ca-ctx-l">{row.label}</span>
            {row.hint ? <span className="ca-rt">{row.hint}</span> : null}
          </button>
        ),
      )}
    </div>
  );
}
