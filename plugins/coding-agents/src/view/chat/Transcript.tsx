/**
 * The conversation: what the user said, what the agent thought and answered, the tools
 * it used with what they took and gave, its questions with their answers as buttons,
 * and its plan.
 */

import { memo, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { Attachment, Block, CompactStatus, PermOption, PlanEntry, ToolKind, ToolPart, ToolStatus } from "../../shared.ts";
import { cx, Icon, Spinner } from "../common.tsx";
import { asPatch, Change, Code, countChange } from "./code.tsx";
import { Markdown, type MarkdownTools, plainText } from "./Markdown.tsx";
import { outputLines } from "./output.ts";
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

function Chip({ att, onRemove, onZoom }: { att: Attachment; onRemove?: () => void; onZoom?: (from: DOMRect) => void }) {
  return (
    <span className="ca-att" title={att.path ?? att.name}>
      {att.kind === "image" && att.data && onZoom ? (
        <button type="button" className="ca-thumbb" aria-label={`Open ${att.name}`} onClick={(event) => onZoom(event.currentTarget.getBoundingClientRect())}>
          <img className="ca-thumb" alt="" src={`data:${att.mime ?? "image/png"};base64,${att.data}`} />
        </button>
      ) : att.kind === "image" && att.data ? (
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

/**
 * What a tool is called on its row: its own name where the agent says it ("Bash",
 * "Grep"; an MCP tool by its last part), else what its kind is.
 */
export function toolName(block: { readonly name?: string; readonly kind: ToolKind }): string {
  const own = block.name?.startsWith("mcp__") ? block.name.split("__").pop() : block.name;
  return own !== undefined && /^[A-Za-z][\w.-]{0,31}$/.test(own) ? own : KIND_NAMES[block.kind];
}

function escaped(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The title of a tool without the word its name already says: "Read src/a.rs" as "src/a.rs". */
export function targetOf(title: string, kind: ToolKind, name: string = KIND_NAMES[kind]): string {
  const words = [...new Set([name, KIND_NAMES[kind], kind])].map(escaped).join("|");
  const stripped = title.replace(new RegExp(`^(${words})\\b[:\\s]*`, "i"), "");
  return stripped === "" ? title : stripped;
}

/** Text a tool gave: Markdown where it is fenced or plainly prose, otherwise as it came. */
function PartText({ text, tools, live, plain = false }: { text: string; tools: BlockTools; live: boolean; plain?: boolean }) {
  const element = useRef<HTMLPreElement | null>(null);
  useLayoutEffect(() => {
    // While the tool runs its newest lines are kept in sight.
    if (live && element.current) element.current.scrollTop = element.current.scrollHeight;
  });
  if (plain) text = outputLines(text);
  else if (/^```/m.test(text)) {
    return (
      <div className="ca-out-md prose-ui">
        <Markdown text={text} tools={tools} />
      </div>
    );
  }
  const lines = text.replace(/\n$/, "").split("\n");
  return (
    <pre ref={element} className="ca-out ca-lines">
      {lines.map((line, index) => (
        <span key={index} className="ca-l">
          {line === "" ? " " : line}
        </span>
      ))}
    </pre>
  );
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
          <span className="ca-pl">+{counts.added}</span>
          {counts.removed > 0 ? <span className="ca-mn">−{counts.removed}</span> : null}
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

function Parts({ parts, tools, id, live = false, plain = false }: { parts: readonly ToolPart[]; tools: BlockTools; id: string; live?: boolean; plain?: boolean }) {
  return (
    <>
      {parts.map((part, index) => {
        const key = `${id}:${index}`;
        if (part.p === "diff") return <DiffPart key={key} part={part} tools={tools} id={key} />;
        if (part.p === "text") return <PartText key={key} text={part.text} tools={tools} live={live} plain={plain} />;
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

/** What a tool's state is, as the mark at the start of its row. */
function StateMark({ status }: { status: ToolStatus }) {
  if (status === "ok")
    return (
      <span className="ca-st ca-st-ok">
        <Icon name="check" size={12} strokeWidth={2.6} />
      </span>
    );
  if (status === "fail")
    return (
      <span className="ca-st ca-st-fail">
        <Icon name="x" size={12} strokeWidth={2.6} />
      </span>
    );
  return (
    <span className="ca-st">
      <span className="ca-turn" />
    </span>
  );
}

/**
 * One use of a tool, as a row: its state, what it is, what it worked on, and what came
 * of it. What it gave opens under the row, in the same place. A command's output is
 * open while it runs and stays open when it failed; one that went well folds away,
 * unless the user opened or closed it themselves.
 */
const ToolRow = memo(function ToolRow({ block, tools }: { block: Extract<Block, { t: "tool" }>; tools: BlockTools }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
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
  const command = block.command;
  // The whole command opens with the output where the row cannot show all of it.
  const longCommand = command !== undefined && (command.includes("\n") || command.length > 100);
  const expandable = block.parts.length > 0 || (command !== undefined ? longCommand : block.input !== undefined);
  const running = block.status === "run" || block.status === "pending";
  const output = block.parts.some((part) => part.p === "text" && part.text.trim() !== "");
  const auto = block.kind === "execute" && output && block.status !== "ok";
  const open = expandable && (chosen ?? auto);
  // What was opened once stays drawn, so that it folds away smoothly.
  const [drawn, setDrawn] = useState(open);
  if (open && !drawn) setDrawn(true);
  const place = block.locations[0];
  const name = toolName(block);
  // A command's row shows the command itself; its output is lines, not Markdown.
  const shell = block.kind === "execute" || block.command !== undefined;
  const firstLine = command?.split("\n")[0];
  const target = firstLine !== undefined ? (command !== firstLine ? `${firstLine} …` : firstLine) : targetOf(block.title, block.kind, name);
  const printed = useMemo(() => {
    if (!shell) return null;
    const text = block.parts
      .filter((part): part is Extract<ToolPart, { p: "text" }> => part.p === "text")
      .map((part) => outputLines(part.text))
      .join("\n")
      .trimEnd();
    return text === "" ? null : text.split("\n");
  }, [block.parts, shell]);
  // Folded, a command's row keeps its newest line in sight; anything else only while it runs.
  const lastLine = useMemo(() => {
    if (open) return null;
    if (shell) return [...(printed ?? [])].reverse().find((line) => line.trim() !== "") ?? null;
    if (!running) return null;
    const text = [...block.parts].reverse().find((part) => part.p === "text");
    if (text?.p !== "text") return null;
    return text.text.trimEnd().split("\n").pop() ?? null;
  }, [block.parts, running, open, shell, printed]);

  return (
    <div className={cx("ca-tl", open && "open")}>
      {/* The whole row folds and unfolds what the tool gave; what is in it that does
          something else (the path, the copy button) keeps the press to itself. */}
      <div
        className={cx("ca-tlh", expandable && "ca-tlh-fold")}
        title={block.about}
        onClick={(event) => {
          if (!expandable || (event.target as Element).closest("button:not(.ca-tg)")) return;
          if ((window.getSelection()?.toString() ?? "") !== "") return;
          setChosen(!open);
        }}
      >
        <StateMark status={block.status} />
        <button
          type="button"
          className="ca-tg"
          aria-expanded={expandable ? open : undefined}
          tabIndex={expandable ? 0 : -1}
          aria-label={`${name} ${target}`}
        >
          <span className={cx("ca-tname", running && "ca-shim")}>{name}</span>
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
              <span className="ca-pl">+{counts.added}</span>
              {counts.removed > 0 ? <span className="ca-mn">−{counts.removed}</span> : null}
            </>
          ) : null}
          {running && printed ? <span className="ca-tm">{printed.length === 1 ? "1 line" : `${printed.length} lines`}</span> : null}
          {block.status === "fail" ? <span className="ca-bad">Failed</span> : null}
          {block.ms !== undefined ? <span className="ca-tm">{took(block.ms)}</span> : null}
          <CopyButton
            tools={tools}
            text={command ?? block.input ?? block.title}
            what={`tool:${block.id}`}
            label={command !== undefined ? "Copy command" : "Copy what it was given"}
          />
        </span>
        {expandable ? (
          <span className="ca-fcv" aria-hidden="true">
            <Icon name="chevron-right" size={12} strokeWidth={2.2} />
          </span>
        ) : null}
      </div>
      {drawn ? (
        <div className={cx("ca-tlo", open && "open")} aria-hidden={!open}>
          <div>
            <div className="ca-tlb">
              {command !== undefined ? (
                longCommand ? (
                  <pre className="ca-out ca-in">
                    <span className="ca-prompt">$ </span>
                    {command}
                  </pre>
                ) : null
              ) : block.input !== undefined && block.kind !== "edit" ? (
                <pre className="ca-out ca-in">{block.input}</pre>
              ) : null}
              <Parts parts={block.parts} tools={tools} id={block.id} live={running} plain={shell} />
            </div>
          </div>
        </div>
      ) : null}
      {lastLine ? <div className="ca-tail">{lastLine}</div> : null}
    </div>
  );
});

function isAllow(option: PermOption): boolean {
  return option.kind.startsWith("allow");
}

/**
 * A question the agent waits on before it goes on: may it do this? It sits in the
 * conversation where the tool would be, marked so that it is seen, with the answers
 * beside it; once answered it is one quiet line.
 */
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
  const allowed = chosen !== undefined && isAllow(chosen);
  const where = block.locations[0] && !block.title.includes(block.locations[0].path) ? block.locations[0].path : null;
  if (!live) {
    return (
      <div className={cx("ca-ipm", "done", !allowed && "lapsed")}>
        <div className="ca-ipmh">
          <span className={cx("ca-st", allowed ? "ca-st-ok" : "ca-st-off")}>
            <Icon name={allowed ? "check" : "x"} size={12} strokeWidth={2.6} />
          </span>
          <span className="ca-ipmt">{block.title}</span>
          <span className="ca-meta">{block.cancelled ? "Not answered: the turn was stopped" : (chosen?.name ?? block.chosen)}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="ca-ipm" onKeyDown={keys} role="group" aria-label={block.title}>
      <div className="ca-ipmh">
        <span className="ca-st ca-st-ask">
          <Icon name="guard" size={13} />
        </span>
        <span className="ca-ipmt">{block.title}</span>
      </div>
      {where ? <div className="ca-ipmw">{where}</div> : null}
      {block.parts.length > 0 ? (
        <div className="ca-perm-parts">
          <Parts parts={block.parts} tools={tools} id={block.id} />
        </div>
      ) : null}
      <div className="ca-perm-opts">
        {block.options.map((option, index) => (
          <button
            key={option.id}
            ref={index === Math.max(primary, 0) ? first : undefined}
            type="button"
            className={cx("ca-opt", index === primary && "primary", option.kind.startsWith("reject") && "ghost")}
            onClick={() => tools.actions.permit(block.id, option.id)}
            aria-keyshortcuts={String(index + 1)}
          >
            <span className="ca-kn">{index + 1}</span>
            {option.name}
            {index === primary ? <span className="ca-kbd ca-kbdp">↵</span> : null}
          </button>
        ))}
        <span className="ca-hint">Esc stops the agent</span>
      </div>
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

const COMPACT_SAID: Record<CompactStatus, string> = {
  running: "Compacting the conversation…",
  done: "Conversation compacted",
  failed: "The conversation could not be compacted",
  stopped: "Compacting was stopped",
};

/**
 * Where the agent made its context smaller: a rule across the transcript, which opens on
 * the summary it goes on from.
 */
const Compacted = memo(function Compacted({
  block,
  tools,
}: {
  block: Extract<Block, { t: "compact" }>;
  tools: BlockTools;
}) {
  const [open, setOpen] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const running = block.status === "running";
  const said = COMPACT_SAID[block.status] + (block.status === "failed" && block.error ? `: ${block.error}` : "");
  const head = (
    <>
      <span className="ca-think-mark">{running ? <Spinner size={12} /> : <Icon name="fold" size={13} />}</span>
      <span className={cx("ca-tt", running && "ca-shim")}>{said}</span>
    </>
  );
  return (
    <div className={cx("ca-reason ca-compact", block.status === "failed" && "ca-compact-failed")}>
      {block.md === "" ? (
        <div className="ca-think ca-compact-head">{head}</div>
      ) : (
        <button
          type="button"
          className="ca-think ca-compact-head"
          onClick={() => {
            setDrawn(true);
            setOpen(!open);
          }}
          aria-expanded={open}
          title={open ? "Hide the summary" : "Show the summary the agent goes on from"}
        >
          {head}
          <span className={cx("ca-chev", open && "on")}>
            <Icon name="chevron" size={11} strokeWidth={2.2} />
          </span>
        </button>
      )}
      <div className={cx("ca-thinkfold", open && "on")} aria-hidden={!open}>
        <div className="ca-thinkclip">
          {drawn ? (
            <div className="ca-thinkbody ca-text prose-ui">
              <Markdown text={block.md} tools={tools} streaming={running} />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
});

const STEP_ICON: Record<PlanEntry["status"], string> = {
  completed: "step-done",
  in_progress: "step-run",
  pending: "step-todo",
};

const STEP_SAID: Record<PlanEntry["status"], string> = {
  completed: "Done: ",
  in_progress: "Under way: ",
  pending: "To do: ",
};

/** A plan's steps on a line that runs through their marks. */
export function PlanSteps({
  entries,
  working,
  from = 0,
  to = entries.length,
}: {
  entries: readonly PlanEntry[];
  working: boolean;
  from?: number;
  to?: number;
}) {
  return (
    <ol className="ca-steps">
      {from > 0 ? <li className="ca-more">{from} done above</li> : null}
      {entries.slice(from, to).map((entry, index) => (
        <li key={from + index} className={`ca-step ca-step-${entry.status}`}>
          <span className="ca-step-ic">
            {/* The mark changes with the step's state, and settles in as it does. */}
            <Icon key={entry.status} className="ca-step-swap" name={STEP_ICON[entry.status]} size={16} />
          </span>
          <span className="ca-sr">{STEP_SAID[entry.status]}</span>
          <span className={cx("ca-step-t", entry.status === "in_progress" && working && "ca-shim")}>{entry.content}</span>
        </li>
      ))}
      {to < entries.length ? <li className="ca-more">{entries.length - to} more</li> : null}
    </ol>
  );
}

/** How many of a plan's steps are done. */
export function stepsDone(entries: readonly PlanEntry[]): number {
  return entries.filter((entry) => entry.status === "completed").length;
}

/**
 * The agent's plan, where it first appeared. While the agent works through it, it is
 * followed above the message box instead, and this says so.
 */
const Plan = memo(function Plan({ block, docked, working }: { block: Extract<Block, { t: "plan" }>; docked: boolean; working: boolean }) {
  const [open, setOpen] = useState(true);
  const done = stepsDone(block.entries);
  if (docked) {
    return (
      <div className="ca-plan-line">
        <span className="ca-muted ca-flex">
          <Icon name="route" size={14} />
        </span>
        <span>Plan</span>
        <span className="ca-muted">
          · {done} of {block.entries.length} done, followed below
        </span>
      </div>
    );
  }
  return (
    <div className={cx("ca-plan", open && "open")}>
      <button type="button" className="ca-planh" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="ca-muted ca-flex">
          <Icon name="route" size={14} />
        </span>
        <span className="ca-plant">Plan</span>
        <span className="ca-pland">
          {done} of {block.entries.length} done
        </span>
        <span className="ca-fcv">
          <Icon name="chevron-right" size={12} strokeWidth={2.2} />
        </span>
      </button>
      <div className="ca-fold">
        <div>
          <PlanSteps entries={block.entries} working={working} />
        </div>
      </div>
    </div>
  );
});

/** A file a turn changed, and by how much. */
interface Touched {
  readonly path: string;
  readonly added: number;
  readonly removed: number;
}

/**
 * The files each finished turn changed, by the id of the turn's last answer: they are
 * listed under it. A turn still under way has none yet.
 */
function touchedByTurn(blocks: readonly Block[], working: boolean): Map<string, readonly Touched[]> {
  const found = new Map<string, readonly Touched[]>();
  let files = new Map<string, { added: number; removed: number }>();
  let last: string | null = null;
  const close = () => {
    if (last !== null && files.size > 0) {
      found.set(
        last,
        [...files].map(([path, counts]) => ({ path, ...counts })),
      );
    }
    files = new Map();
    last = null;
  };
  for (const block of blocks) {
    if (block.t === "user") close();
    else if (block.t === "text" && !block.streaming) last = block.id;
    else if (block.t === "tool" && block.status === "ok") {
      for (const part of block.parts) {
        if (part.p !== "diff") continue;
        const counts = countChange(part.oldText, part.newText);
        const held = files.get(part.path) ?? { added: 0, removed: 0 };
        files.set(part.path, { added: held.added + counts.added, removed: held.removed + counts.removed });
      }
    }
  }
  if (!working) close();
  return found;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/** The files a turn changed, under its answer, each opened by a press. */
function TouchedFiles({ files, tools }: { files: readonly Touched[]; tools: BlockTools }) {
  return (
    <div className="ca-srcs">
      <span className="ca-srcl">{files.length === 1 ? "1 file" : `${files.length} files`}</span>
      {files.map((file) => (
        <button key={file.path} type="button" className="ca-src" title={file.path} onClick={() => tools.open(file.path)}>
          <Icon name="file" size={12} />
          {baseName(file.path)}
          {file.added > 0 ? <span className="ca-pl">+{file.added}</span> : null}
          {file.removed > 0 ? <span className="ca-mn">−{file.removed}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** A picture shown large over the conversation, grown from where it was pressed. */
function Lightbox({ att, from, onClose }: { att: Attachment; from: DOMRect; onClose(): void }) {
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      onClose();
    };
    document.addEventListener("keydown", key, true);
    return () => document.removeEventListener("keydown", key, true);
  }, [onClose]);
  const origin = `${from.left + from.width / 2}px ${from.top + from.height / 2}px`;
  return (
    <div className="ca-lb" role="dialog" aria-label={att.name} onClick={onClose}>
      <img
        className="ca-lbimg"
        style={{ transformOrigin: origin }}
        alt={att.name}
        src={`data:${att.mime ?? "image/png"};base64,${att.data ?? ""}`}
      />
      <span className="ca-lbcap">{att.name}</span>
    </div>
  );
}

const BlockView = memo(function BlockView({
  block,
  tools,
  files,
  docked,
  working,
}: {
  block: Block;
  tools: BlockTools;
  files: readonly Touched[] | undefined;
  docked: boolean;
  working: boolean;
}) {
  const [zoomed, setZoomed] = useState<{ att: Attachment; from: DOMRect } | null>(null);
  switch (block.t) {
    case "user":
      return (
        <div className="ca-user">
          {block.atts && block.atts.length > 0 ? (
            <div className="ca-uatts">
              {block.atts.map((att, index) => (
                <Chip key={index} att={att} onZoom={(from) => setZoomed({ att, from })} />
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
          {zoomed ? <Lightbox att={zoomed.att} from={zoomed.from} onClose={() => setZoomed(null)} /> : null}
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
            <div className="ca-rise">
              {files ? <TouchedFiles files={files} tools={tools} /> : null}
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
            </div>
          )}
        </>
      );
    case "think":
      return <Think block={block} tools={tools} />;
    case "tool":
      return <ToolRow block={block} tools={tools} />;
    case "perm":
      return <PermCard block={block} tools={tools} />;
    case "plan":
      return <Plan block={block} docked={docked} working={working} />;
    case "note":
      return <div className={cx("ca-note", block.tone && `ca-note-${block.tone}`)}>{block.text}</div>;
    case "compact":
      return <Compacted block={block} tools={tools} />;
  }
});

/** Drawn again only when the conversation or its tools change, not as the user types. */
export const Transcript = memo(function Transcript({
  blocks,
  tools,
  working,
  planDocked,
}: {
  blocks: readonly Block[];
  tools: BlockTools;
  working: boolean;
  planDocked: boolean;
}) {
  const touched = useMemo(() => touchedByTurn(blocks, working), [blocks, working]);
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
        // A right press opens the conversation's menu, which has the selection's ways itself.
        onPointerUp={(event) => {
          if (event.button !== 2) selected();
        }}
      >
        <div className="ca-tx" aria-live={working ? "off" : "polite"}>
          {blocks.map((block) => (
            <div key={block.id} className={cx("ca-blk", block.t === "perm" && "ca-enter-perm")} data-block={block.id}>
              <BlockView block={block} tools={tools} files={touched.get(block.id)} docked={planDocked} working={working} />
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
});
