/**
 * A file's changes, hunk by hunk. Each hunk has a header of the view's own (the lines
 * hidden above it, what it is inside of, and the user's decision) and under it the
 * hunk's lines, drawn and coloured by the diff library. Notes sit under the lines they
 * are about, and the composer under the line the user pressed `+` on.
 */

import { parsePatchFiles, registerCustomCSSVariableTheme } from "@pierre/diffs";
import {
  type DiffLineAnnotation,
  FileDiff as PierreDiff,
  type FileDiffMetadata,
} from "@pierre/diffs/react";
import { useTheme } from "@lume/plugin-kit";
import {
  type CSSProperties,
  memo,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { splitPatch } from "../host/patch.ts";
import {
  type Args,
  CALLS,
  type Display,
  type FileDiff,
  type FileSides,
  type HunkInfo,
  type Mark,
  type NewNote,
  type Note,
  type NoteKind,
  type Recipient,
} from "../shared.ts";
import { keyOf, labelOf } from "../host/recipients.ts";
import { AgentAvatar } from "./avatar.tsx";
import { Icon } from "./icons.tsx";
import { count } from "./model.ts";
import { RecipientButton, RecipientList, stillThere, useRecipients } from "./recipients.tsx";
import { useReview } from "./store.tsx";

/** How many more lines a press on a hunk's hidden lines shows. */
const EXPAND_BY = 20;

/** The name the diff library knows the window's colours by. */
const THEME = "lume";

// The colours of code are the terminal's own, so a diff reads like the terminal beside
// it and follows the user's theme. Each is a variable the page already holds.
registerCustomCSSVariableTheme(THEME, {
  foreground: "var(--lume-color-text)",
  background: "var(--lume-color-surface)",
  "token-comment": "var(--lume-terminal-palette-8)",
  "token-string-expression": "var(--lume-terminal-palette-2)",
  "token-string": "var(--lume-terminal-palette-2)",
  "token-constant": "var(--lume-terminal-palette-3)",
  "token-keyword": "var(--lume-terminal-palette-5)",
  "token-parameter": "var(--lume-color-text)",
  "token-function": "var(--lume-terminal-palette-4)",
  "token-punctuation": "var(--lume-color-text-muted)",
  "token-link": "var(--lume-terminal-palette-6)",
  "token-inserted": "var(--lume-terminal-palette-2)",
  "token-deleted": "var(--lume-terminal-palette-1)",
});

/** What the library's own page inside each hunk is styled with, beyond its options. */
const INNER_CSS = `
  :host { --diffs-gap-block: 0px; }
  [data-code] { scrollbar-width: none; }
  [data-annotation-content] { font-family: var(--lume-font-ui-family), system-ui, sans-serif; }
`;

/** A rejected hunk's new lines are struck through: they are on their way out. */
const REJECTED_CSS = `
  [data-line][data-line-type="change-addition"] {
    text-decoration: line-through;
    text-decoration-color: color-mix(in srgb, var(--lume-color-status-danger) 55%, transparent);
    opacity: 0.5;
  }
`;

const FRAME: CSSProperties = {
  ["--diffs-font-family" as string]: "var(--lume-font-family), var(--lume-font-fallback)",
  ["--diffs-font-size" as string]: "12px",
  ["--diffs-line-height" as string]: "20px",
  ["--diffs-dark-bg" as string]: "var(--lume-color-surface)",
  ["--diffs-light-bg" as string]: "var(--lume-color-surface)",
  ["--diffs-addition-color-override" as string]: "var(--lume-color-status-success)",
  ["--diffs-deletion-color-override" as string]: "var(--lume-color-status-danger)",
  ["--diffs-modified-color-override" as string]: "var(--lume-color-status-info)",
  // A line is pressed to write a note on it, not to select it.
  ["--diffs-bg-selection-override" as string]: "transparent",
  ["--diffs-bg-selection-number-override" as string]: "transparent",
  ["--diffs-annotation-bg" as string]: "transparent",
};

/** Whether the user was told, this run, that notes have nowhere to be sent. */
let toldUnsent = false;

/** Who the last note was for, which the next one in this review is for too. */
let lastTo: Recipient | null = null;

/** What the composer gives of a note: who it is for, and whether it is sent at once. */
interface Addressed {
  /** None is whoever a review goes to when it is sent. */
  readonly to: Recipient | undefined;
  /** A new session is started with this note alone. */
  readonly start: boolean;
  /** Who that is, in a few words. */
  readonly label: string;
}

/** A line the user is writing a note on. */
interface Composing {
  readonly hunk: string;
  readonly side: Note["side"];
  readonly line: number;
  readonly endLine?: number;
}

/** What is drawn under a line: the notes on it, and the composer if it is open there. */
interface Under {
  readonly notes: readonly Note[];
  readonly composing: Composing | null;
}

const KINDS: readonly { readonly kind: NoteKind; readonly label: string; readonly ask: string }[] =
  [
    { kind: "change", label: "Change", ask: "What should change here?" },
    { kind: "question", label: "Question", ask: "Ask about this line…" },
    { kind: "nit", label: "Nit", ask: "A small thing to tidy…" },
  ];

function Composer({
  onAdd,
  onCancel,
}: {
  onAdd: (kind: NoteKind, text: string, how: Addressed) => void;
  onCancel: () => void;
}) {
  const { snapshot } = useReview();
  const { reach, options, usual, optionOf } = useRecipients();
  const [kind, setKind] = useState<NoteKind>("change");
  const [text, setText] = useState("");
  // None is whoever a review goes to; the user's own choice is kept as they made it.
  const [picked, setPicked] = useState<Recipient | null>(() =>
    lastTo !== null && stillThere(lastTo, reach) ? lastTo : null,
  );
  const [choosing, setChoosing] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const timer = setTimeout(() => field.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, []);
  const chosen = picked !== null && stillThere(picked, reach) ? picked : null;
  const to = chosen ?? usual ?? options[0]?.to ?? null;
  const option = optionOf(to);
  const fresh = to?.kind === "new";
  const add = () => {
    if (text.trim() === "") return;
    onAdd(kind, text, {
      // A note for the usual recipient names nobody, so it follows who that is.
      to: chosen ?? (usual === null ? (to ?? undefined) : undefined),
      start: fresh,
      label: to === null ? "" : labelOf(to, reach),
    });
  };
  return (
    <div className="rv-note rv-compose">
      <div className="rv-note-head">
        <span className="rv-kinds" role="radiogroup" aria-label="What kind of note">
          {KINDS.map((one) => (
            <button
              key={one.kind}
              type="button"
              role="radio"
              aria-checked={kind === one.kind}
              className="rv-kind"
              data-on={kind === one.kind}
              onClick={() => {
                setKind(one.kind);
                field.current?.focus();
              }}
            >
              {one.label}
            </button>
          ))}
        </span>
        <span className="rv-space" />
        {snapshot.canSend && options.length > 0 && (
          <RecipientButton
            option={option}
            open={choosing}
            onToggle={() => setChoosing(!choosing)}
          />
        )}
      </div>
      {choosing && (
        <RecipientList
          options={options}
          chosen={to === null ? null : keyOf(to)}
          onClose={() => {
            setChoosing(false);
            field.current?.focus();
          }}
          onPick={(one) => {
            // Someone new is asked once: the note after it goes to the usual recipient again.
            lastTo = one.to.kind === "new" ? null : one.to;
            setPicked(one.to);
            setChoosing(false);
            field.current?.focus();
          }}
        />
      )}
      <textarea
        ref={field}
        className="rv-ta"
        rows={2}
        aria-label="Note for the agent"
        placeholder={KINDS.find((one) => one.kind === kind)?.ask}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            add();
          } else if (event.key === "Escape") {
            event.preventDefault();
            if (choosing) setChoosing(false);
            else onCancel();
          }
        }}
      />
      <div className="rv-note-head">
        <span className="rv-dim">Ctrl+Enter add · Esc cancel</span>
        <span className="rv-space" />
        <button type="button" className="rv-btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="rv-btn rv-pri" data-off={text.trim() === ""} onClick={add}>
          {fresh && snapshot.canSend ? "Add and start review" : "Add note"}
        </button>
      </div>
    </div>
  );
}

function NoteCard({ note }: { note: Note }) {
  const { snapshot, run } = useReview();
  const { reach, options, toOf, optionOf } = useRecipients();
  const [choosing, setChoosing] = useState(false);
  const to = toOf(note.to);
  const option = optionOf(to);
  const label = to === null ? "" : labelOf(to, reach);
  const remove = () => run(CALLS.note, { op: "delete", id: note.id } satisfies Args["note"]);
  const from = note.from;
  return (
    <div className="rv-note" data-resolved={note.resolved}>
      <div className="rv-note-head">
        {from === undefined ? (
          <span className="rv-av">Y</span>
        ) : (
          <AgentAvatar agent={snapshot.reviewers.find((one) => one.id === from.reviewer)?.agent} label={from.label} />
        )}
        <span className="rv-who">{note.from === undefined ? "You" : note.from.label}</span>
        {note.from !== undefined && !note.sent && (
          <span className="rv-pill" data-kind="finding">
            Finding
          </span>
        )}
        {note.sent && note.sentTo !== undefined && <span className="rv-to">to {note.sentTo}</span>}
        {!note.sent && snapshot.canSend && options.length > 0 && (
          <>
            <span className="rv-to rv-to-word">to</span>
            <RecipientButton
              small
              option={option}
              open={choosing}
              onToggle={() => setChoosing(!choosing)}
            />
          </>
        )}
        <span className="rv-space" />
        {note.kind !== "change" && (
          <span className="rv-pill" data-kind={note.kind}>
            {note.kind === "question" ? "Question" : "Nit"}
          </span>
        )}
        {note.sent ? (
          <>
            <span className="rv-pill" data-kind="sent">
              Sent
            </span>
            <button type="button" className="rv-link" onClick={remove}>
              Resolve
            </button>
          </>
        ) : (
          <>
            <span className="rv-pill" data-kind="pending">
              Pending
            </span>
            {snapshot.canSend && to !== null && (
              <button
                type="button"
                className="rv-link"
                title={`Send this note alone to ${label}`}
                onClick={() =>
                  run(
                    CALLS.askToFix,
                    { id: note.id } satisfies Args["askToFix"],
                    `Sent the note to ${label}`,
                  )
                }
              >
                <Icon name="send" size={12} /> Send now
              </button>
            )}
            <button type="button" className="rv-link" onClick={remove}>
              Delete
            </button>
          </>
        )}
      </div>
      {choosing && !note.sent && (
        <RecipientList
          options={options}
          chosen={to === null ? null : keyOf(to)}
          onClose={() => setChoosing(false)}
          onPick={(one) => {
            setChoosing(false);
            run(CALLS.note, { op: "to", id: note.id, to: one.to } satisfies Args["note"]);
          }}
        />
      )}
      <div className="rv-note-text">{note.text}</div>
    </div>
  );
}

/** A hunk's lines as the library takes them, with how many lines above were added. */
interface Shaped {
  readonly meta: FileDiffMetadata | null;
  /** The text of each line, by side and number, for quoting in a note. */
  readonly text: ReadonlyMap<string, string>;
  readonly oldRange: readonly [number, number];
  readonly newRange: readonly [number, number];
}

function shape(
  header: string,
  hunk: HunkInfo & { text: string },
  above: readonly string[],
): Shaped {
  const body = hunk.text.split("\n").slice(1);
  if (body[body.length - 1] === "") body.pop();
  const extra = above.length;
  const oldStart = hunk.oldStart - extra;
  const newStart = hunk.newStart - extra;
  const context = /^@@[^@]*@@(.*)$/.exec(hunk.header)?.[1] ?? "";
  const lines = [...above.map((line) => ` ${line}`), ...body];
  const patch =
    `${header}@@ -${oldStart},${hunk.oldLines + extra} +${newStart},${hunk.newLines + extra} @@${context}\n` +
    `${lines.join("\n")}\n`;
  const text = new Map<string, string>();
  let old = oldStart;
  let now = newStart;
  for (const line of lines) {
    const mark = line[0];
    if (mark === "\\") continue;
    if (mark !== "+") text.set(`deletions:${old}`, line.slice(1));
    if (mark !== "-") text.set(`additions:${now}`, line.slice(1));
    if (mark !== "+") old += 1;
    if (mark !== "-") now += 1;
  }
  let meta: FileDiffMetadata | null = null;
  try {
    meta = parsePatchFiles(patch)[0]?.files[0] ?? null;
  } catch {
    meta = null;
  }
  return {
    meta,
    text,
    oldRange: [oldStart, oldStart + hunk.oldLines + extra],
    newRange: [newStart, newStart + hunk.newLines + extra],
  };
}

const HunkLines = memo(function HunkLines({
  shaped,
  display,
  mark,
  under,
  renderUnder,
  onGutter,
}: {
  shaped: Shaped;
  display: Display;
  mark: Mark | undefined;
  under: readonly DiffLineAnnotation<Under>[];
  renderUnder: (annotation: DiffLineAnnotation<Under>) => ReactNode;
  onGutter: ((side: Note["side"], line: number, endLine: number) => void) | null;
}) {
  const theme = useTheme();
  const options = useMemo(
    () => ({
      theme: THEME,
      themeType: theme.scheme === "light" ? ("light" as const) : ("dark" as const),
      diffStyle: display.layout === "split" ? ("split" as const) : ("unified" as const),
      diffIndicators: display.markers,
      lineDiffType: display.inline,
      disableBackground: !display.backgrounds,
      overflow: display.wrap ? ("wrap" as const) : ("scroll" as const),
      disableFileHeader: true,
      hunkSeparators: "simple" as const,
      expandUnchanged: false,
      enableGutterUtility: onGutter !== null,
      lineHoverHighlight: "disabled" as const,
      unsafeCSS: INNER_CSS + (mark === "rejected" ? REJECTED_CSS : ""),
      ...(onGutter === null
        ? {}
        : {
            onGutterUtilityClick: (range: {
              start: number;
              end: number;
              side?: Note["side"];
              endSide?: Note["side"];
            }) => {
              const side = range.endSide ?? range.side ?? "additions";
              onGutter(side, Math.min(range.start, range.end), Math.max(range.start, range.end));
            },
          }),
    }),
    [theme.scheme, display, mark, onGutter],
  );
  if (shaped.meta === null) {
    return <div className="rv-plain">These lines could not be read as a diff.</div>;
  }
  return (
    <PierreDiff<Under>
      fileDiff={shaped.meta}
      options={options}
      style={FRAME}
      lineAnnotations={under as DiffLineAnnotation<Under>[]}
      selectedLines={null}
      renderAnnotation={renderUnder}
      disableWorkerPool
    />
  );
});

export interface FileHunksProps {
  readonly diff: FileDiff;
  /** What the file is in the review; none for a commit's or a patch file's, which is only read. */
  readonly entry: { readonly path: string; readonly staged: boolean } | null;
  /** Gives both sides of the file whole, for the lines hidden above a hunk. */
  readonly sides: (() => Promise<FileSides>) | null;
}

export function FileHunks({ diff, entry, sides }: FileHunksProps) {
  const { snapshot, run, call, say } = useReview();
  const split = useMemo(() => splitPatch(diff.patch), [diff.patch]);
  const [extra, setExtra] = useState<Readonly<Record<string, number>>>({});
  const [whole, setWhole] = useState<readonly string[] | null>(null);
  const [composing, setComposing] = useState<Composing | null>(null);
  const marks =
    entry === null ? {} : (snapshot.marks[`${entry.staged ? "s" : "w"}:${entry.path}`] ?? {});
  const notes = useMemo(
    () =>
      entry === null
        ? []
        : snapshot.notes.filter(
            (note) => note.path === entry.path && note.staged === entry.staged && !note.resolved,
          ),
    [snapshot.notes, entry],
  );

  // Another file, or the same one changed: what was opened on the old one is let go.
  useEffect(() => {
    setExtra({});
    setWhole(null);
    setComposing(null);
  }, [diff.patch]);

  const expand = async (key: string, hidden: number) => {
    let lines = whole;
    if (lines === null) {
      if (sides === null) return;
      try {
        const both = await sides();
        lines = (both.new ?? both.old ?? "").split("\n");
        setWhole(lines);
      } catch {
        return;
      }
    }
    setExtra((before) => ({ ...before, [key]: Math.min(hidden, (before[key] ?? 0) + EXPAND_BY) }));
  };

  const setMark = (keys: readonly string[], mark: Mark | null) => {
    if (entry === null) return;
    run(CALLS.mark, { path: entry.path, staged: entry.staged, keys, mark } satisfies Args["mark"]);
  };

  if (diff.binary)
    return <div className="rv-plain">A binary file: there are no lines to show.</div>;
  if (diff.truncated) {
    return <div className="rv-plain">This file's changes are too long to show here.</div>;
  }
  if (split.hunks.length === 0) {
    return (
      <div className="rv-plain">Nothing changed in the file's lines (its mode or name did).</div>
    );
  }

  let end = 1;
  return (
    <div className="rv-hunks" data-layout={snapshot.display.layout}>
      {split.hunks.map((hunk) => {
        // The lines between the hunk before and this one, which the patch leaves out.
        const hidden = Math.max(0, hunk.newStart - end);
        end = hunk.newStart + hunk.newLines;
        const shown = whole === null ? 0 : Math.min(hidden, extra[hunk.key] ?? 0);
        return (
          <Hunk
            key={hunk.key}
            header={split.header}
            hunk={hunk}
            whole={whole}
            shown={shown}
            hidden={hidden - shown}
            canExpand={sides !== null}
            onExpand={() => void expand(hunk.key, hidden)}
            mark={marks[hunk.key]}
            onMark={entry === null ? null : (mark) => setMark([hunk.key], mark)}
            notes={notes}
            composing={composing?.hunk === hunk.key ? composing : null}
            onCompose={
              entry === null
                ? null
                : (side, line, endLine) =>
                    setComposing({
                      hunk: hunk.key,
                      side,
                      line: endLine,
                      ...(endLine === line ? {} : { endLine: line }),
                    })
            }
            onCancel={() => setComposing(null)}
            onAdd={(kind, text, quote, how) => {
              if (entry === null || composing === null) return;
              const first = Math.min(composing.line, composing.endLine ?? composing.line);
              const last = Math.max(composing.line, composing.endLine ?? composing.line);
              const note: NewNote = {
                path: entry.path,
                staged: entry.staged,
                side: composing.side,
                line: first,
                ...(last === first ? {} : { endLine: last }),
                kind,
                text,
                quote,
                ...(how.to === undefined ? {} : { to: how.to }),
              };
              setComposing(null);
              call<{ id: string }>(CALLS.note, { op: "add", note } satisfies Args["note"])
                .then((added) => {
                  // Someone new was asked: the session is started with this note alone.
                  if (!how.start || !snapshot.canSend) return;
                  run(
                    CALLS.askToFix,
                    { id: added.id } satisfies Args["askToFix"],
                    `Started ${how.label} with the note`,
                  );
                })
                .catch(() => undefined);
              if (!snapshot.canSend && !toldUnsent) {
                toldUnsent = true;
                say(
                  "The note is kept with this review. No plugin that reaches agents is installed.",
                );
              }
            }}
          />
        );
      })}
    </div>
  );
}

function Hunk({
  header,
  hunk,
  whole,
  shown,
  hidden,
  canExpand,
  onExpand,
  mark,
  onMark,
  notes,
  composing,
  onCompose,
  onCancel,
  onAdd,
}: {
  header: string;
  hunk: HunkInfo & { text: string };
  /** The file's lines now, once they were asked for, and how many above the hunk are shown. */
  whole: readonly string[] | null;
  shown: number;
  hidden: number;
  canExpand: boolean;
  onExpand: () => void;
  mark: Mark | undefined;
  onMark: ((mark: Mark | null) => void) | null;
  notes: readonly Note[];
  composing: Composing | null;
  onCompose: ((side: Note["side"], line: number, endLine: number) => void) | null;
  onCancel: () => void;
  onAdd: (kind: NoteKind, text: string, quote: string, how: Addressed) => void;
}) {
  const { snapshot } = useReview();
  const shaped = useMemo(
    () =>
      shape(
        header,
        hunk,
        whole === null ? [] : whole.slice(hunk.newStart - 1 - shown, hunk.newStart - 1),
      ),
    [header, hunk, whole, shown],
  );
  // The lines are drawn again only when what they show changes, not when a handler does.
  const compose = useRef(onCompose);
  compose.current = onCompose;
  const gutter = useMemo(
    () =>
      onCompose === null
        ? null
        : (side: Note["side"], line: number, endLine: number) =>
            compose.current?.(side, line, endLine),
    [onCompose === null],
  );
  const inside = /^@@[^@]*@@ ?(.*)$/.exec(hunk.header)?.[1] ?? "";

  const under = useMemo(() => {
    const at = new Map<
      string,
      { side: Note["side"]; line: number; notes: Note[]; composing: Composing | null }
    >();
    const slot = (side: Note["side"], line: number) => {
      const key = `${side}:${line}`;
      let held = at.get(key);
      if (!held) {
        held = { side, line, notes: [], composing: null };
        at.set(key, held);
      }
      return held;
    };
    for (const note of notes) {
      const [from, to] = note.side === "additions" ? shaped.newRange : shaped.oldRange;
      const line = note.endLine ?? note.line;
      if (line >= from && line < to) slot(note.side, line).notes.push(note);
    }
    if (composing !== null) slot(composing.side, composing.line).composing = composing;
    return [...at.values()].map((one): DiffLineAnnotation<Under> => ({
      side: one.side,
      lineNumber: one.line,
      metadata: { notes: one.notes, composing: one.composing },
    }));
  }, [notes, composing, shaped]);

  const latest = useRef({ onAdd, onCancel, shaped });
  latest.current = { onAdd, onCancel, shaped };
  const renderUnder = useMemo(
    () => (annotation: DiffLineAnnotation<Under>) => {
      const held = annotation.metadata;
      if (!held) return null;
      return (
        <div className="rv-under">
          {held.notes.map((note) => (
            <NoteCard key={note.id} note={note} />
          ))}
          {held.composing !== null && (
            <Composer
              onCancel={() => latest.current.onCancel()}
              onAdd={(kind, text, how) => {
                const composing = held.composing;
                if (composing === null) return;
                const first = Math.min(composing.line, composing.endLine ?? composing.line);
                const last = Math.max(composing.line, composing.endLine ?? composing.line);
                const quote: string[] = [];
                for (let line = first; line <= last; line++) {
                  const found = latest.current.shaped.text.get(`${composing.side}:${line}`);
                  if (found !== undefined) quote.push(found);
                }
                latest.current.onAdd(kind, text, quote.join("\n"), how);
              }}
            />
          )}
        </div>
      );
    },
    [],
  );

  return (
    <section className="rv-hunk" data-mark={mark ?? "none"} aria-label={hunk.header}>
      <header className="rv-dh" title={hunk.header.replace(/(@@[^@]*@@).*/, "$1")}>
        {hidden > 0 &&
          (canExpand ? (
            <button
              type="button"
              className="rv-dh-exp"
              onClick={onExpand}
              title="Show the lines above"
            >
              <Icon name="unfold" size={12} weight={2.2} /> {count(hidden, "line")}
            </button>
          ) : (
            <span className="rv-dh-exp" data-off="true">
              {count(hidden, "line")}
            </span>
          ))}
        <span className="rv-dh-ctx">{inside}</span>
        <span className="rv-space" />
        {onMark !== null &&
          (mark === undefined ? (
            <span className="rv-dh-act">
              <button
                type="button"
                className="rv-ib"
                data-tone="reject"
                aria-label="Reject this change"
                title="Reject this change"
                onClick={() => onMark("rejected")}
              >
                <Icon name="x" size={11} weight={2.6} />
              </button>
              <button
                type="button"
                className="rv-ib"
                data-tone="accept"
                aria-label="Accept this change"
                title="Accept this change"
                onClick={() => onMark("accepted")}
              >
                <Icon name="check" size={11} weight={2.8} />
              </button>
            </span>
          ) : (
            <>
              <span className="rv-done" data-tone={mark === "accepted" ? "accept" : "reject"}>
                {mark === "accepted" ? (
                  <>
                    <Icon name="check" size={11} weight={2.8} /> Accepted
                  </>
                ) : (
                  "Rejected, will revert"
                )}
              </span>
              <button type="button" className="rv-link" onClick={() => onMark(null)}>
                Undo
              </button>
            </>
          ))}
      </header>
      <HunkLines
        shaped={shaped}
        display={snapshot.display}
        mark={mark}
        under={under}
        renderUnder={renderUnder}
        onGutter={gutter}
      />
    </section>
  );
}
