/**
 * The conversation: what the user said, what the agent thought and answered, the tools
 * it used with what they took and gave, its questions with their answers as buttons,
 * and its plan.
 */

import { memo, type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import type { Attachment, Block, PermOption, ToolKind, ToolPart } from "../../shared.ts";
import { cx, Icon, Spinner } from "../common.tsx";
import { asPatch, Change, Code, countChange } from "./code.tsx";
import { Markdown, type MarkdownTools, plainText } from "./Markdown.tsx";
import { type ChatActions, took } from "./store.ts";

export interface BlockTools extends MarkdownTools {
  readonly actions: ChatActions;
  setLayout(layout: "unified" | "split"): void;
  quote(text: string): void;
}

function CopyButton({ tools, text, what, label, children }: { tools: BlockTools; text: string; what: string; label: string; children?: ReactNode }) {
  const done = tools.copied === what;
  return (
    <button type="button" className={cx("ca-act", done && "copied")} onClick={() => tools.copy(text, what)} aria-label={label} title={label}>
      <Icon name={done ? "check" : "copy"} />
      {children}
    </button>
  );
}

function Chip({ att, onRemove }: { att: Attachment; onRemove?: () => void }) {
  return (
    <span className="ca-att" title={att.path ?? att.name}>
      {att.kind === "image" && att.data ? (
        <img className="ca-thumb" alt="" src={`data:${att.mime ?? "image/png"};base64,${att.data}`} />
      ) : (
        <span className="ca-k">
          <Icon name={att.name.endsWith("/") ? "folder" : "file"} />
        </span>
      )}
      <span className="ca-n">{att.name}</span>
      {att.meta ? <span className="ca-m">{att.meta}</span> : null}
      {onRemove ? (
        <button type="button" className="ca-x" onClick={onRemove} aria-label={`Remove ${att.name}`}>
          <Icon name="x" size={10} />
        </button>
      ) : null}
    </span>
  );
}

export { Chip };

const KIND_NAMES: Record<ToolKind, string> = {
  read: "Read",
  edit: "Edit",
  delete: "Delete",
  move: "Move",
  search: "Search",
  execute: "Run",
  think: "Think",
  fetch: "Fetch",
  switch_mode: "Mode",
  other: "Tool",
};

/** The title of a tool without the word its kind already says: "Read src/a.rs" as "src/a.rs". */
function targetOf(title: string, kind: ToolKind): string {
  const name = KIND_NAMES[kind];
  const stripped = title.replace(new RegExp(`^(${name}|${kind})\\b[:\\s]*`, "i"), "");
  return stripped === "" ? title : stripped;
}

/** Text a tool gave: Markdown where it is fenced or plainly prose, otherwise as it came. */
function PartText({ text, tools }: { text: string; tools: BlockTools }) {
  if (/^```/m.test(text)) {
    return (
      <div className="ca-out-md prose-ui">
        <Markdown text={text} tools={tools} />
      </div>
    );
  }
  return <pre className="ca-out">{text}</pre>;
}

function DiffPart({ part, tools, id, bare }: { part: Extract<ToolPart, { p: "diff" }>; tools: BlockTools; id: string; bare?: boolean }) {
  const counts = useMemo(() => countChange(part.oldText, part.newText), [part.oldText, part.newText]);
  const isNew = part.oldText === null || part.oldText === "";
  return (
    <div className="ca-dv">
      <div className="ca-dvh">
        {bare ? null : (
          <>
            <span className="ca-muted ca-flex">
              <Icon name="file" />
            </span>
            <button type="button" className="ca-path ca-fn" onClick={() => tools.open(part.path)} title="Open">
              {part.path}
            </button>
          </>
        )}
        {isNew ? <span className="ca-new">new file</span> : null}
        <span className="ca-cnt">
          {counts.removed > 0 ? <span className="ca-mn">−{counts.removed}</span> : null}
          <span className="ca-pl">+{counts.added}</span>
        </span>
        <span className="ca-grow" />
        {isNew ? null : (
          <div className="ca-seg" role="group" aria-label="Diff layout">
            <button type="button" aria-pressed={tools.layout === "unified"} onClick={() => tools.setLayout("unified")}>
              Unified
            </button>
            <button type="button" aria-pressed={tools.layout === "split"} onClick={() => tools.setLayout("split")}>
              Split
            </button>
          </div>
        )}
        <CopyButton tools={tools} text={asPatch(part.path, part.oldText, part.newText)} what={id} label="Copy as patch" />
      </div>
      {isNew ? (
        <Code name={part.path} text={part.newText} numbers />
      ) : (
        <Change path={part.path} oldText={part.oldText} newText={part.newText} layout={tools.layout} />
      )}
    </div>
  );
}

function Parts({ parts, tools, id }: { parts: readonly ToolPart[]; tools: BlockTools; id: string }) {
  return (
    <>
      {parts.map((part, index) => {
        const key = `${id}:${index}`;
        if (part.p === "diff") return <DiffPart key={key} part={part} tools={tools} id={key} />;
        if (part.p === "text") return <PartText key={key} text={part.text} tools={tools} />;
        if (part.p === "image") return <img key={key} className="ca-out-img" alt="What the tool gave" src={`data:${part.mime};base64,${part.data}`} />;
        return (
          <div key={key} className="ca-out ca-muted">
            Ran in a terminal of the agent's own.
          </div>
        );
      })}
    </>
  );
}

const ToolCard = memo(function ToolCard({ block, tools }: { block: Extract<Block, { t: "tool" }>; tools: BlockTools }) {
  const [open, setOpen] = useState(false);
  const diffs = block.parts.filter((part): part is Extract<ToolPart, { p: "diff" }> => part.p === "diff");
  const counts = useMemo(() => {
    let added = 0;
    let removed = 0;
    for (const diff of diffs) {
      const one = countChange(diff.oldText, diff.newText);
      added += one.added;
      removed += one.removed;
    }
    return { added, removed };
    // The parts of a block are replaced whole when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [block.parts]);
  const expandable = block.parts.length > 0 || block.input !== undefined;
  const running = block.status === "run" || block.status === "pending";
  const place = block.locations[0];
  const target = targetOf(block.title, block.kind);
  const lastLine = useMemo(() => {
    if (!running || open) return null;
    const text = [...block.parts].reverse().find((part) => part.p === "text");
    if (text?.p !== "text") return null;
    return text.text.trimEnd().split("\n").pop() ?? null;
  }, [block.parts, running, open]);

  return (
    <div className={cx("ca-tc", open && "open")}>
      {/* The whole row folds and unfolds the card; what is in it that does something
          else (the path, the copy button) keeps the press to itself. */}
      <div
        className={cx("ca-th", expandable && "ca-th-fold")}
        onClick={(event) => {
          if (!expandable || (event.target as Element).closest("button:not(.ca-tg)")) return;
          if ((window.getSelection()?.toString() ?? "") !== "") return;
          setOpen(!open);
        }}
      >
        <button
          type="button"
          className="ca-tg"
          aria-expanded={expandable ? open : undefined}
          tabIndex={expandable ? 0 : -1}
          aria-label={`${KIND_NAMES[block.kind]} ${target}`}
        >
          <span className={cx("ca-chev", open && "on")}>
            <Icon name="chevron" size={11} strokeWidth={2.2} />
          </span>
          <span className={cx("ca-tname", running && "ca-shim")}>{KIND_NAMES[block.kind]}</span>
        </button>
        {place && target.includes(place.path) ? (
          <button type="button" className="ca-path" onClick={() => tools.open(place.path)} title="Open">
            {target}
          </button>
        ) : (
          <span className="ca-path">{target}</span>
        )}
        <span className="ca-meta">
          {diffs.length > 0 ? (
            <>
              {counts.removed > 0 ? <span className="ca-mn">−{counts.removed}</span> : null}
              <span className="ca-pl">+{counts.added}</span>
            </>
          ) : null}
          {block.status === "fail" ? (
            <span className="ca-badge err">
              <Icon name="x" size={11} strokeWidth={2.6} />
              Failed
            </span>
          ) : block.status === "ok" && block.kind === "execute" ? (
            <span className="ca-badge ok">
              <Icon name="check" size={12} />
              Done
            </span>
          ) : null}
          {block.ms !== undefined ? <span className="ca-tm">{took(block.ms)}</span> : null}
          <CopyButton tools={tools} text={block.input ?? block.title} what={`tool:${block.id}`} label="Copy what it was given" />
        </span>
      </div>
      {lastLine ? <div className="ca-last">{lastLine}</div> : null}
      {expandable && open ? (
        <div className="ca-exp">
          {block.input !== undefined && block.kind !== "edit" ? <pre className="ca-out ca-in">{block.input}</pre> : null}
          <Parts parts={block.parts} tools={tools} id={block.id} />
        </div>
      ) : null}
    </div>
  );
});

function isAllow(option: PermOption): boolean {
  return option.kind.startsWith("allow");
}

const PermCard = memo(function PermCard({ block, tools }: { block: Extract<Block, { t: "perm" }>; tools: BlockTools }) {
  const live = block.chosen === undefined && !block.cancelled;
  const first = useRef<HTMLButtonElement | null>(null);
  const primary = block.options.findIndex(isAllow);
  useEffect(() => {
    // The question takes the keyboard when it comes, so that a key answers it.
    if (live) first.current?.focus({ preventScroll: true });
  }, [live]);
  const keys = (event: KeyboardEvent) => {
    if (!live) return;
    const number = Number(event.key);
    const option = Number.isInteger(number) && number >= 1 ? block.options[number - 1] : undefined;
    if (option) {
      event.preventDefault();
      tools.actions.permit(block.id, option.id);
    }
  };
  const chosen = block.options.find((option) => option.id === block.chosen);
  return (
    <div className={cx("ca-perm", !live && "done")} onKeyDown={keys}>
      <div className="ca-ph2">
        <span className="ca-dot" />
        {block.title}
      </div>
      {block.locations[0] && !block.title.includes(block.locations[0].path) ? (
        <div className="ca-muted ca-perm-where">{block.locations[0].path}</div>
      ) : null}
      {block.parts.length > 0 ? (
        <div className="ca-perm-parts">
          <Parts parts={block.parts} tools={tools} id={block.id} />
        </div>
      ) : null}
      {live ? (
        <>
          <div className="ca-opts" role="group" aria-label={block.title}>
            {block.options.map((option, index) => (
              <button
                key={option.id}
                ref={index === Math.max(primary, 0) ? first : undefined}
                type="button"
                className={cx("ca-opt", index === primary && "primary")}
                onClick={() => tools.actions.permit(block.id, option.id)}
                aria-keyshortcuts={String(index + 1)}
              >
                <span className="ca-kn">{index + 1}</span>
                {option.name}
                {index === primary ? <span className="ca-kbd ca-kbdp">↵</span> : null}
              </button>
            ))}
          </div>
          <div className="ca-hint">Press a number to choose · Esc stops the agent</div>
        </>
      ) : (
        <div className="ca-res">{block.cancelled ? "Not answered: the turn was stopped." : `You chose: ${chosen?.name ?? block.chosen}`}</div>
      )}
    </div>
  );
});

/**
 * What the agent thought before it answered. It is folded to one line, which starts
 * where the answer's text does, and opens when the line is pressed.
 */
const Think = memo(function Think({ block, tools }: { block: Extract<Block, { t: "think" }>; tools: BlockTools }) {
  const [open, setOpen] = useState(false);
  // What was opened once stays drawn, so it folds away smoothly; until then it is not drawn at all.
  const [drawn, setDrawn] = useState(false);
  const label = block.streaming ? "Thinking…" : block.ms !== undefined && block.ms >= 1000 ? `Thought for ${Math.round(block.ms / 1000)}s` : "Thought";
  return (
    <div className="ca-reason">
      <button
        type="button"
        className="ca-think"
        onClick={() => {
          setDrawn(true);
          setOpen(!open);
        }}
        aria-expanded={open}
      >
        <span className="ca-think-mark">{block.streaming ? <Spinner size={12} /> : <Icon name="brain" size={13} />}</span>
        <span className={cx("ca-tt", block.streaming && "ca-shim")}>{label}</span>
        <span className={cx("ca-chev", open && "on")}>
          <Icon name="chevron" size={11} strokeWidth={2.2} />
        </span>
      </button>
      <div className={cx("ca-thinkfold", open && "on")} aria-hidden={!open}>
        <div className="ca-thinkclip">
          {drawn ? (
            <div className="ca-thinkbody ca-text prose-ui">
              <Markdown text={block.text} tools={tools} streaming={block.streaming === true} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const Plan = memo(function Plan({ block }: { block: Extract<Block, { t: "plan" }> }) {
  const done = block.entries.filter((entry) => entry.status === "completed").length;
  return (
    <div className="ca-plan">
      <div className="ca-plan-head">
        Plan
        <span className="ca-muted">
          {done} of {block.entries.length} done
        </span>
      </div>
      <ul>
        {block.entries.map((entry, index) => (
          <li key={index} className={`ca-plan-${entry.status}`}>
            <span className="ca-plan-mark" aria-hidden="true">
              {entry.status === "completed" ? <Icon name="check" size={11} strokeWidth={2.6} /> : null}
            </span>
            <span className="ca-sr">{entry.status === "completed" ? "Done: " : entry.status === "in_progress" ? "Under way: " : "To do: "}</span>
            {entry.content}
          </li>
        ))}
      </ul>
    </div>
  );
});

const BlockView = memo(function BlockView({ block, tools }: { block: Block; tools: BlockTools }) {
  switch (block.t) {
    case "user":
      return (
        <div className="ca-user">
          {block.atts && block.atts.length > 0 ? (
            <div className="ca-uatts">
              {block.atts.map((att, index) => (
                <Chip key={index} att={att} />
              ))}
            </div>
          ) : null}
          {block.text !== "" ? <div className="ca-bubble">{block.text}</div> : null}
          <div className="ca-acts">
            <CopyButton tools={tools} text={block.text} what={`md:${block.id}`} label="Copy">
              Copy
            </CopyButton>
            <button type="button" className="ca-act" onClick={() => tools.quote(block.text)} aria-label="Quote in reply">
              <Icon name="quote" />
              Quote
            </button>
          </div>
        </div>
      );
    case "text":
      return (
        <>
          <div className="ca-text prose-ui">
            <Markdown text={block.md} tools={tools} streaming={block.streaming === true} />
            {block.streaming ? <span className="ca-caret" aria-hidden="true" /> : null}
          </div>
          {block.streaming ? null : (
            <div className="ca-acts">
              <CopyButton tools={tools} text={block.md} what={`md:${block.id}`} label="Copy as Markdown">
                Copy
              </CopyButton>
              <CopyButton tools={tools} text={plainText(block.md)} what={`pt:${block.id}`} label="Copy as plain text">
                Plain text
              </CopyButton>
              <button type="button" className="ca-act" onClick={() => tools.quote(plainText(block.md))} aria-label="Quote in reply">
                <Icon name="quote" />
                Quote
              </button>
            </div>
          )}
        </>
      );
    case "think":
      return <Think block={block} tools={tools} />;
    case "tool":
      return <ToolCard block={block} tools={tools} />;
    case "perm":
      return <PermCard block={block} tools={tools} />;
    case "plan":
      return <Plan block={block} />;
    case "note":
      return <div className={cx("ca-note", block.tone && `ca-note-${block.tone}`)}>{block.text}</div>;
  }
});

export function Transcript({ blocks, tools, working }: { blocks: readonly Block[]; tools: BlockTools; working: boolean }) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const lastTop = useRef(0);
  const [selection, setSelection] = useState<{ x: number; y: number; text: string } | null>(null);

  // The newest is kept in sight, unless the user went up to read.
  useEffect(() => {
    const element = scroller.current;
    if (element && stick.current) element.scrollTop = element.scrollHeight;
  });

  // What is drawn a moment later (a diff, a diagram) makes the conversation taller
  // without anything changing in it: the newest is kept in sight through that too.
  useEffect(() => {
    const element = scroller.current;
    const content = element?.firstElementChild;
    if (!element || !content) return;
    const observer = new ResizeObserver(() => {
      if (stick.current) element.scrollTop = element.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const gone = () => {
      if ((window.getSelection()?.toString().trim() ?? "") === "") setSelection(null);
    };
    document.addEventListener("selectionchange", gone);
    return () => document.removeEventListener("selectionchange", gone);
  }, []);

  const selected = () => {
    const chosen = window.getSelection();
    const text = chosen?.toString().trim() ?? "";
    const element = scroller.current;
    if (!chosen || text === "" || chosen.rangeCount === 0 || !element) {
      setSelection(null);
      return;
    }
    const box = chosen.getRangeAt(0).getBoundingClientRect();
    const frame = element.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return;
    setSelection({
      x: Math.min(Math.max(box.left + box.width / 2 - frame.left, 70), frame.width - 70),
      y: Math.max(box.top - frame.top - 40, 4),
      text,
    });
  };

  return (
    <div className="ca-scroll-wrap">
      <div
        className="ca-scroll"
        ref={scroller}
        onScroll={(event) => {
          // Only going up lets go of the end. A scroll is heard a moment after it
          // happens, and by then more may have been written below: being short of the
          // end then does not mean the user left it.
          const element = event.currentTarget;
          const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 48;
          if (atEnd) stick.current = true;
          else if (element.scrollTop < lastTop.current - 2) stick.current = false;
          lastTop.current = element.scrollTop;
          if (selection) setSelection(null);
        }}
        onPointerUp={selected}
      >
        <div className="ca-tx" aria-live={working ? "off" : "polite"}>
          {blocks.map((block) => (
            <div key={block.id} className={cx("ca-blk", block.t === "perm" && "ca-enter-perm")}>
              <BlockView block={block} tools={tools} />
            </div>
          ))}
        </div>
      </div>
      {selection ? (
        <div className="ca-selbub" style={{ left: selection.x, top: selection.y }} onPointerDown={(event) => event.preventDefault()}>
          <CopyButton tools={tools} text={selection.text} what="selection" label="Copy the selection">
            Copy
          </CopyButton>
          <button
            type="button"
            className="ca-act"
            onClick={() => {
              tools.quote(selection.text);
              window.getSelection()?.removeAllRanges();
              setSelection(null);
            }}
          >
            <Icon name="quote" />
            Quote
          </button>
        </div>
      ) : null}
    </div>
  );
}
