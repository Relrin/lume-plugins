/**
 * The sidebar, in one of two layouts. In a tab: a header with the Workspaces and Agents
 * tabs, then the rows of the one on show. Split: the workspaces' names above, and below a
 * divider the sessions of the one picked, or every agent. Each machine lists its
 * workspaces, and each open workspace what runs in it.
 */

import { Menu, type MenuItem, Popover, useViewState } from "@lume/plugin-kit";
import {
  createContext,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

import {
  type AddAnswer,
  CALLS,
  type Item,
  type ItemState,
  type NewChoice,
  type Pull,
  type Settings,
  type Snapshot,
  type Sub,
  type Tile as TileKind,
} from "../shared.ts";
import { Icon, type IconName } from "./icons.tsx";
import {
  agentCounts,
  agentRows,
  ago,
  EMPTY_UI,
  heightOf,
  type ItemRow as ItemRowData,
  mostUrgent,
  type Reviewed,
  type Row,
  sessionsTitle,
  type SpaceAction,
  spaceMenu,
  splitBottomRows,
  splitTopRows,
  type Ui,
  workspaceRows,
} from "./rows.ts";
import { useSide } from "./store.tsx";
import { Window } from "./Window.tsx";

/** What this view keeps across its restarts. */
interface Kept extends Ui {
  readonly tab: "spaces" | "agents";
  /** The height the divider was dragged to, in the split layout; null for as tall as needed. */
  readonly top: number | null;
}

const ON_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** How often the times on the rows are brought up to date. */
const TICK_MS = 30_000;

/** The split layout's upper list, unless the divider was dragged: at most this tall. */
const TOP_MAX = 300;
const TOP_MIN = 80;
/** How far the divider moves for a key. */
const TOP_STEP = 16;

type SetUi = (change: (before: Kept) => Partial<Kept>) => void;

/** What every row needs from the sidebar around it. */
interface RowsEnv {
  readonly setUi: SetUi;
  readonly now: number;
  readonly snapshot: Snapshot;
}

const RowsContext = createContext<RowsEnv | null>(null);

function useRows(): RowsEnv {
  const env = useContext(RowsContext);
  if (env === null) throw new Error("useRows is used inside the sidebar");
  return env;
}

/** The time now, brought up to date every so often. */
function useNow(every: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(timer);
  }, [every]);
  return now;
}

/** The indent guides of a row `depth` levels down. */
function Guide({ depth }: { depth: number }) {
  if (depth === 0) return null;
  return (
    <span className="sb-guide" style={{ width: depth * 18 }} aria-hidden="true">
      {Array.from({ length: depth }, (_, at) => (
        <span key={at} className="sb-guide-line" style={{ left: (at + 1) * 18 - 9 }} />
      ))}
    </span>
  );
}

function Chevron({ collapsed }: { collapsed: boolean }) {
  return (
    <span className="sb-chevron" style={{ transform: collapsed ? "rotate(-90deg)" : undefined }}>
      <Icon name="chevron" size={12} />
    </span>
  );
}

/** How many agents wait on the user: with a dot in the header, the count alone on a workspace's row. */
function Waiting({ count, title, plain = false }: { count: number; title: string; plain?: boolean }) {
  return (
    <span className={plain ? "sb-waiting sb-waiting-plain" : "sb-waiting"} title={title}>
      {plain ? null : <span className="sb-dot" />}
      {count}
    </span>
  );
}

/** A pull request's number, which opens it. It sits in a row's own button, so it is no button itself. */
function PullMark({ pull }: { pull: Pull }) {
  const { run } = useSide();
  return (
    <span
      className="sb-mono sb-git-pr"
      title={`Pull request #${pull.number}: open it`}
      onClick={(event) => {
        event.stopPropagation();
        run(CALLS.openUrl, { url: pull.url });
      }}
    >
      #{pull.number}
    </span>
  );
}

/** What git says on a workspace's row: the branch, the changes, the commits, the pull request. */
function GitMarks({ row }: { row: Extract<Row, { type: "space" }> }) {
  const { run } = useSide();
  const git = row.space.git;
  if (git === undefined) return null;
  if (git.blocked !== undefined) {
    const { label, machine, fix } = git.blocked;
    if (machine === undefined || fix === undefined) {
      return (
        <span className="sb-git-lock" title={`Git can't run on ${label}`}>
          <Icon name="lock" size={12} />
        </span>
      );
    }
    // It sits in the row's own button, so it is no button itself.
    const what = fix === "allow" ? `Allow git on ${label}` : `Sign in to ${label}`;
    return (
      <span
        className="sb-git-lock"
        data-acts=""
        title={`Git can't run on ${label} yet. ${what}`}
        onClick={(event) => {
          event.stopPropagation();
          run(CALLS.unblockGit, { machine, fix });
        }}
      >
        <Icon name="lock" size={12} />
      </span>
    );
  }
  return (
    <>
      {row.branch ? <span className="sb-mono sb-git-branch sb-ellipsis">{git.branch}</span> : null}
      {row.git && git.dirty > 0 ? (
        <span className="sb-mono sb-git-dirty" title="Uncommitted changes">
          ●{git.dirty}
        </span>
      ) : null}
      {row.git && git.up > 0 ? (
        <span className="sb-mono sb-git-up" title="Commits to push">
          ↑{git.up}
        </span>
      ) : null}
      {row.git && git.down > 0 ? (
        <span className="sb-mono sb-git-down" title="Commits to pull">
          ↓{git.down}
        </span>
      ) : null}
      {row.pr && git.pr !== undefined ? <PullMark pull={git.pr} /> : null}
    </>
  );
}

const STATE_TITLES: Readonly<Record<ItemState, string>> = {
  wait: "Needs you",
  work: "Working",
  done: "Done",
  idle: "Idle",
};

/** The mark at the right of an agent's row: how it stands. */
function Glyph({ state, size = 10 }: { state: ItemState; size?: number }) {
  return (
    <span className={`sb-glyph sb-glyph-${state}`} title={STATE_TITLES[state]} style={{ "--sb-glyph": `${size}px` } as CSSProperties}>
      <span aria-hidden="true" />
      <span className="sb-hidden">{STATE_TITLES[state]}</span>
    </span>
  );
}

const TILE_ICONS: Readonly<Partial<Record<TileKind, IconName>>> = { claude: "sparkle", codex: "bolt", local: "lens" };

/** The small square that says what runs in a row: an agent's mark, or a terminal's prompt. */
function Tile({ item }: { item: Item }) {
  if (item.type === "term") return <TermMark />;
  // The agent's own mark where Coding agents has one; a letter or sign for one the user added.
  if (item.mark !== undefined) return <BrandMark svg={item.mark} label={item.kindLabel ?? ""} />;
  return <AgentMark tile={item.tile ?? "other"} label={item.kindLabel} />;
}

function TermMark() {
  return (
    <span className="sb-kind" title="Terminal">
      <Icon name="prompt" size={13} />
    </span>
  );
}

function AgentMark({ tile, label }: { tile: TileKind; label: string | undefined }) {
  const icon = TILE_ICONS[tile];
  return (
    <span className={`sb-kind sb-tile-${tile}`} title={label}>
      {icon === undefined ? <span className="sb-tile-letter">{[...(label ?? "?")][0]?.toUpperCase()}</span> : <Icon name={icon} size={10} />}
    </span>
  );
}

/**
 * An agent's own mark, as Coding agents draws it. It is shown as a picture, which runs
 * nothing, with what it draws in the text's colour drawn in the theme's text colour.
 */
function BrandMark({ svg, label }: { svg: string; label: string }) {
  return (
    <span className="sb-kind sb-brand" title={label}>
      <img src={pictureOf(svg)} alt="" draggable={false} />
    </span>
  );
}

/** The pictures marks were drawn as, by the mark and the text's colour they were drawn in. */
const pictures = new Map<string, string>();

/** A mark as a picture, its `currentColor` the theme's text colour as it is now. */
function pictureOf(svg: string): string {
  const text = getComputedStyle(document.documentElement).getPropertyValue("--lume-color-text").trim();
  const key = `${text}\n${svg}`;
  let picture = pictures.get(key);
  if (picture === undefined) {
    const drawing = /^[#(),.%\w\s-]+$/.test(text) ? svg.replaceAll("currentColor", text) : svg;
    picture = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(drawing)}`;
    // A theme changed now and then leaves pictures of its colours behind: few are kept.
    if (pictures.size > 64) pictures.clear();
    pictures.set(key, picture);
  }
  return picture;
}

/**
 * What a workspace's "+" offers once an agent could open there: a terminal first, as the
 * "+" opens by itself, then each agent in each form it can open in, by its own mark.
 */
function addItems(choices: readonly NewChoice[]): MenuItem[] {
  return [
    {
      id: "terminal",
      label: (
        <span className="sb-menu-line">
          <TermMark />
          New terminal
        </span>
      ),
    },
    { separator: true },
    ...choices.map((choice, at) => ({
      id: `agent:${at}`,
      label: (
        <span className="sb-menu-line">
          {choice.icon === undefined ? <AgentMark tile={choice.tile} label={choice.label} /> : <BrandMark svg={choice.icon} label={choice.label} />}
          {choice.label}
        </span>
      ),
      hint: choice.form === "chat" ? "Chat" : "Terminal",
    })),
  ];
}

/** The signs agents are known by where one reviews: in a circle, in the agent's colour. */
const AVATAR_SIGNS: Readonly<Partial<Record<TileKind, string>>> = { claude: "✳", codex: "◎", opencode: "▢", pi: "π" };

function Avatar({ tile, label }: { tile: TileKind; label: string }) {
  return (
    <span className={`sb-avatar sb-avatar-${tile}`} title={label}>
      {AVATAR_SIGNS[tile] ?? [...label][0]?.toUpperCase()}
    </span>
  );
}

/** `opened` are the agents whose subagents are shown before the user folds or opens any. */
export function Sidebar({ opened }: { opened?: Readonly<Record<string, boolean>> }) {
  const { snapshot, problem } = useSide();
  const [kept, setKept] = useViewState<Kept>({ ...EMPTY_UI, expanded: opened ?? {}, tab: "spaces", top: null });
  const now = useNow(TICK_MS);
  const setUi: SetUi = useCallback((change) => setKept((before) => ({ ...before, ...change(before) })), [setKept]);
  if (snapshot === null) return <div className="sb-root" />;
  // A view kept from before a setting was added has none of it.
  const ui: Kept = { ...EMPTY_UI, ...kept };
  const density = snapshot.settings.density;
  const style = {
    "--sb-h": `${density === "comfortable" ? 34 : 28}px`,
    "--sb-fs": density === "comfortable" ? "13.5px" : "13px",
  } as CSSProperties;
  return (
    <RowsContext.Provider value={{ setUi, now, snapshot }}>
      <div className="sb-root" style={style}>
        {snapshot.settings.layout === "split" ? <Split ui={ui} /> : <Tabs ui={ui} />}
        {problem === null ? null : (
          <div className="sb-problem" role="status">
            {problem}
          </div>
        )}
      </div>
    </RowsContext.Provider>
  );
}

/** The layout with the Workspaces and Agents tabs. */
function Tabs({ ui }: { ui: Kept }) {
  const { snapshot, setUi } = useRows();
  const { agents, waiting } = agentCounts(snapshot);
  const rows = ui.tab === "spaces" ? workspaceRows(snapshot, ui) : agentRows(snapshot, ui);
  return (
    <>
      <div className="sb-head">
        <div className="sb-seg" role="group" aria-label="Sidebar view">
          <button type="button" className="sb-btn sb-seg-btn" aria-pressed={ui.tab === "spaces"} onClick={() => setUi(() => ({ tab: "spaces" }))}>
            Workspaces
          </button>
          <button type="button" className="sb-btn sb-seg-btn" aria-pressed={ui.tab === "agents"} onClick={() => setUi(() => ({ tab: "agents" }))}>
            Agents <span className="sb-count">{agents}</span>
          </button>
        </div>
        <span className="sb-spacer" />
        {waiting > 0 ? <Waiting count={waiting} title="Agents waiting on you" /> : null}
      </div>
      {ui.tab === "spaces" && snapshot.hosts.length === 0 ? (
        <div className="sb-empty">Nothing to list yet.</div>
      ) : ui.tab === "agents" && rows.length === 0 ? (
        <AgentsEmpty />
      ) : (
        <Rows rows={rows} density={snapshot.settings.density} label={ui.tab === "spaces" ? "Workspaces" : "Agents"} className="sb-scroll" />
      )}
    </>
  );
}

function AgentsEmpty() {
  const { snapshot } = useRows();
  return snapshot.agents === "on" ? (
    <div className="sb-empty">
      No agents yet.
      <span className="sb-muted">The agents you start are listed here, by what they are doing.</span>
    </div>
  ) : (
    <div className="sb-empty">
      No agents to list.
      <span className="sb-muted">Agents are listed once the Coding agents add-on is installed.</span>
    </div>
  );
}

/** The layout with the workspaces above and the sessions below. */
function Split({ ui }: { ui: Kept }) {
  const { snapshot, setUi } = useRows();
  const { waiting } = agentCounts(snapshot);
  const root = useRef<HTMLDivElement>(null);
  const top = splitTopRows(snapshot, ui);
  const bottom = splitBottomRows(snapshot, ui);
  const density = snapshot.settings.density;
  const topStyle: CSSProperties = ui.top === null ? { maxHeight: TOP_MAX, flex: "0 1 auto" } : { height: ui.top, flex: "none" };
  const highest = () => Math.max(TOP_MIN, (root.current?.clientHeight ?? 600) * 0.7);
  const resize = (to: number) => setUi(() => ({ top: Math.round(Math.min(highest(), Math.max(TOP_MIN, to))) }));
  const topNow = () => root.current?.querySelector<HTMLElement>(".sb-split-top")?.offsetHeight ?? TOP_MAX;
  return (
    <div ref={root} className="sb-split">
      <div className="sb-split-head">
        <span className="sb-split-title">Workspaces</span>
        <span className="sb-spacer" />
        {waiting > 0 ? <Waiting count={waiting} title="Agents waiting on you" /> : null}
      </div>
      <Rows rows={top} density={density} label="Workspaces" className="sb-scroll sb-split-top" style={topStyle} />
      <Divider value={ui.top ?? topNow()} highest={highest} onMove={resize} startAt={topNow} />
      <div className="sb-split-head sb-split-sessions">
        <span className="sb-split-title sb-ellipsis">{sessionsTitle(snapshot, ui)}</span>
        <span className="sb-spacer" />
        <div className="sb-seg sb-seg-small" role="group" aria-label="Sessions scope">
          <button type="button" className="sb-btn sb-seg-btn" aria-pressed={ui.scope === "space"} onClick={() => setUi(() => ({ scope: "space" }))}>
            This workspace
          </button>
          <button type="button" className="sb-btn sb-seg-btn" aria-pressed={ui.scope === "all"} onClick={() => setUi(() => ({ scope: "all" }))}>
            All agents
          </button>
        </div>
      </div>
      {bottom.length === 0 ? (
        ui.scope === "all" ? (
          <AgentsEmpty />
        ) : (
          <div className="sb-empty">Nothing runs in this workspace.</div>
        )
      ) : (
        <Rows rows={bottom} density={density} label="Sessions" className="sb-scroll" />
      )}
    </div>
  );
}

/** The line between the split layout's two lists, dragged or moved with the arrow keys. */
function Divider({
  value,
  highest,
  onMove,
  startAt,
}: {
  value: number;
  highest: () => number;
  onMove: (to: number) => void;
  startAt: () => number;
}) {
  const drag = useRef<{ y: number; from: number } | null>(null);
  const down = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { y: event.clientY, from: startAt() };
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current !== null) onMove(drag.current.from + event.clientY - drag.current.y);
  };
  const up = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") onMove(startAt() - TOP_STEP);
    else if (event.key === "ArrowDown") onMove(startAt() + TOP_STEP);
    else return;
    event.preventDefault();
  };
  return (
    <div
      className="sb-divider"
      role="separator"
      aria-orientation="horizontal"
      aria-label="Workspaces and sessions divider"
      aria-valuemin={TOP_MIN}
      aria-valuemax={Math.round(highest())}
      aria-valuenow={Math.round(value)}
      title="Drag to resize"
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={key}
    >
      <span className="sb-grip" />
    </div>
  );
}

/** The space above a row that stands apart from the one before it. */
function gapOf(row: Row): number {
  if (row.type === "section") return 6;
  if (row.type === "host") return 10;
  return 0;
}

function Rows({
  rows,
  density,
  label,
  className,
  style,
}: {
  rows: readonly Row[];
  density: Settings["density"];
  label: string;
  className: string;
  style?: CSSProperties;
}) {
  const heightOfRow = useCallback((row: Row) => heightOf(row, density), [density]);
  return (
    <Window
      rows={rows}
      keyOf={(row) => row.key}
      heightOf={heightOfRow}
      gapOf={gapOf}
      render={(row) => <RowView row={row} />}
      className={className}
      {...(style === undefined ? {} : { style })}
      label={label}
    />
  );
}

function RowView({ row }: { row: Row }): ReactNode {
  const { run } = useSide();
  const { setUi, snapshot } = useRows();
  const toggle = (key: string) => setUi((before) => ({ collapsed: { ...before.collapsed, [key]: !before.collapsed[key] } }));
  switch (row.type) {
    case "section":
      return (
        <button type="button" className="sb-btn sb-section" aria-expanded={!row.collapsed} onClick={() => toggle(row.fold)}>
          <Chevron collapsed={row.collapsed} />
          <span className={row.tone === undefined ? undefined : `sb-tone sb-tone-${row.tone}`}>{row.label}</span>
          <span className="sb-count">{row.count}</span>
        </button>
      );
    case "host": {
      const { host } = row;
      const adds = host.adds && host.kind !== "ssh";
      // A server the application gave up on, or was never asked to reach, is reached from here.
      const connect = host.state === "offline" ? "Reconnect now" : host.state === "idle" && host.kind === "rex" ? "Connect" : null;
      return (
        <div className="sb-space-row sb-host" data-state={host.state} title={host.reason}>
          <Icon name={host.kind === "local" ? "monitor" : "server"} size={14} />
          <span className="sb-host-name">{host.label}</span>
          {adds ? (
            <button
              type="button"
              className="sb-btn sb-add"
              aria-label={`New workspace on ${host.label}`}
              title={`New workspace on ${host.label}`}
              aria-expanded={row.menuOpen}
              data-open={row.menuOpen ? "" : undefined}
              onClick={() => setUi((before) => ({ menu: before.menu === host.id ? null : host.id }))}
            >
              <Icon name="plus" size={13} />
            </button>
          ) : null}
          <span className="sb-spacer" />
          {connect === null ? null : (
            <button type="button" className="sb-btn sb-reconnect" onClick={() => run(CALLS.connectHost, { host: host.id })}>
              {connect}
            </button>
          )}
          {host.state === "connecting" || host.state === "waiting" ? <span className="sb-connecting" aria-hidden="true" /> : null}
          <span className="sb-mono sb-meta">{host.meta}</span>
        </div>
      );
    }
    case "option": {
      const { host, option } = row;
      const pick = () => {
        setUi(() => ({ menu: null }));
        if (option === "folder") run(CALLS.openFolder, { host: host.id });
        else run(CALLS.emptyWorkspace, { host: host.id });
      };
      return (
        <div className="sb-option-box" data-first={row.first ? "" : undefined} data-last={row.last ? "" : undefined}>
          <button type="button" className="sb-btn sb-option" onClick={pick}>
            <span className="sb-option-icon">
              <Icon name={option === "folder" ? "folder" : "plus-square"} size={15} />
            </span>
            <span className="sb-option-text">
              <span className="sb-option-label">{option === "folder" ? "Open folder…" : "Empty workspace"}</span>
              <span className="sb-option-hint">{option === "folder" ? `A folder on ${host.label} becomes a workspace` : "Starts with one terminal"}</span>
            </span>
            {option === "folder" ? <span className="sb-mono sb-key">{ON_MAC ? "⌘O" : "Ctrl O"}</span> : null}
          </button>
        </div>
      );
    }
    case "space":
      return <SpaceRow row={row} />;
    case "item":
      return <ItemRow row={row} />;
    case "sub":
      return <SubRow row={row} />;
    case "reviewer":
      return <ReviewerRow row={row} />;
    case "branch":
      return (
        <div className="sb-line sb-branch">
          <Guide depth={row.depth} />
          <span className="sb-branch-body" title={row.tree.path}>
            <Icon name="git-branch" size={13} />
            <span className="sb-mono sb-branch-name sb-ellipsis">{row.tree.branch ?? "detached"}</span>
            {row.pr && row.tree.pr !== undefined ? <PullMark pull={row.tree.pr} /> : null}
          </span>
        </div>
      );
    case "quiet":
      return (
        <div className="sb-line">
          <Guide depth={row.depth} />
          <button
            type="button"
            className="sb-btn sb-quiet"
            onClick={() => setUi((before) => ({ quiet: { ...before.quiet, [row.space.key]: !before.quiet[row.space.key] } }))}
          >
            {row.open ? (
              "Hide quiet items"
            ) : (
              <>
                <span>{row.count} quiet</span>
                <span className="sb-faint">· done or idle</span>
              </>
            )}
          </button>
        </div>
      );
  }
}

/** What a row says of its review: ready for it, or reviewed. */
function ReviewMark({ review }: { review: Reviewed | undefined }) {
  if (review?.mark === "ready") {
    return (
      <span className="sb-ready" title="Finished, with changes to review">
        Ready for review
      </span>
    );
  }
  if (review?.mark === "reviewed") {
    return (
      <span className="sb-reviewed" title="Reviewed">
        <Icon name="check" size={10} />
      </span>
    );
  }
  return null;
}

/**
 * What a press on a session's row does: while the review is open and has the session's
 * changes, it filters the review to them, or back to every file when it already is.
 */
function useReviewPress(review: Reviewed | undefined): (() => void) | null {
  const { run } = useSide();
  const { snapshot } = useRows();
  if (review === undefined || snapshot.review?.open !== true) return null;
  return () => run(CALLS.reviewSession, { key: review.picked ? null : review.key });
}

type SpaceRowData = Extract<Row, { type: "space" }>;

/**
 * A workspace's row. A right press, or the menu key or Shift+F10 on its name, opens its menu: switch
 * to it, a new terminal in it, rename it in place, close it, delete it. Its "+" opens a terminal, or,
 * where an agent could open there too, a menu of the terminal and the agents.
 */
function SpaceRow({ row }: { row: SpaceRowData }) {
  const { run, ask } = useSide();
  const { setUi, snapshot } = useRows();
  // The workspace's own menu, or what its "+" offers.
  const [menu, setMenu] = useState<"space" | readonly NewChoice[] | null>(null);
  const [asking, setAsking] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { host, space } = row;
  const toggle = (key: string) => setUi((before) => ({ collapsed: { ...before.collapsed, [key]: !before.collapsed[key] } }));
  const choose = () => {
    if (row.split) {
      // Picking a workspace lists its sessions below and marks the one that most needs
      // looking at; the tabs stay as they are.
      const urgent = mostUrgent(space);
      setUi(() => ({
        picked: space.key,
        scope: "space",
        chosen: urgent === null ? null : { item: urgent.key, focus: snapshot.focus?.pane ?? null },
      }));
    }
    if (space.rex !== undefined) {
      if (!space.current) run(CALLS.showRex, { host: space.rex.host, session: space.rex.session });
      return;
    }
    if (!space.open) {
      run(CALLS.openWorkspace, { name: space.name });
      return;
    }
    if (!row.split) toggle(space.key);
  };
  const agents = snapshot.agents === "on" && space.rex === undefined;
  const addLabel = agents ? `New terminal or agent in ${space.name} on ${host.label}` : `New terminal in ${space.name} on ${host.label}`;
  // On a server the "+" opens a terminal even with agents installed: say why.
  const addTitle = space.rex !== undefined && snapshot.agents === "on" ? `${addLabel}. Agents run on this PC only.` : addLabel;
  const choices = typeof menu === "object" && menu !== null ? menu : null;
  const add = () => {
    if (space.rex !== undefined) {
      run(CALLS.showRex, { host: space.rex.host });
      return;
    }
    if (choices !== null) {
      setMenu(null);
      return;
    }
    if (asking) return;
    // The plugin's code opens the terminal itself where nothing else could open.
    setMenu(null);
    setAsking(true);
    void ask<AddAnswer>(CALLS.add, { name: space.name }).then((answer) => {
      setAsking(false);
      if (answer !== null && answer.choices.length > 0) setMenu(answer.choices);
    });
  };
  const pickAdd = (id: string) => {
    setMenu(null);
    const choice = id.startsWith("agent:") ? choices?.[Number(id.slice("agent:".length))] : undefined;
    if (choice === undefined) {
      run(CALLS.newTerminal, { name: space.name });
      return;
    }
    run(CALLS.newSession, {
      name: space.name,
      agent: choice.agent,
      ...(choice.profile !== undefined ? { profile: choice.profile } : {}),
      form: choice.form,
    });
  };
  const expandable = !row.split && space.open && space.rex === undefined;
  const items = spaceMenu(space);
  const openMenu = () => {
    if (items.length > 0) setMenu("space");
  };
  const context = (event: MouseEvent) => {
    if (items.length === 0) return;
    event.preventDefault();
    openMenu();
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      openMenu();
    }
  };
  const act = (id: string) => {
    setMenu(null);
    switch (id as SpaceAction) {
      case "switch":
        run(CALLS.openWorkspace, { name: space.name });
        break;
      case "new":
        run(CALLS.newTerminal, { name: space.name });
        break;
      case "rename":
        setRenaming(true);
        break;
      case "close":
        run(CALLS.closeWorkspace, { name: space.name });
        break;
      case "delete":
        run(CALLS.deleteWorkspace, { name: space.name });
        break;
    }
  };
  const letter = (
    <span className="sb-letter" style={{ "--sb-tint": `var(--sb-tint-${space.tint})` } as CSSProperties}>
      {space.letter}
    </span>
  );
  return (
    <Popover
      open={menu !== null}
      onClose={() => setMenu(null)}
      label={choices === null ? `Workspace ${space.name}` : `New in ${space.name}`}
      className="sb-menu"
      anchor={
        <div
          className="sb-space-row sb-space"
          data-closed={space.open ? undefined : ""}
          data-picked={row.picked ? "" : undefined}
          onContextMenu={context}
        >
          {renaming ? (
            <span className="sb-space-name sb-renaming">
              {letter}
              <RenameField
                name={space.name}
                label={`New name for ${space.name}`}
                onDone={(to) => {
                  setRenaming(false);
                  if (to !== null) run(CALLS.renameWorkspace, { name: space.name, to });
                }}
              />
            </span>
          ) : (
            <button
              type="button"
              className="sb-btn sb-space-name"
              aria-expanded={expandable ? !row.collapsed : undefined}
              aria-current={row.picked ? "true" : undefined}
              aria-haspopup={items.length > 0 ? "menu" : undefined}
              title={space.open ? space.name : `Open ${space.name}`}
              onClick={choose}
              onKeyDown={keyed}
            >
              {letter}
              <span className="sb-ellipsis">{space.name}</span>
            </button>
          )}
          <button
            type="button"
            className="sb-btn sb-add sb-add-space"
            aria-label={addLabel}
            title={addTitle}
            aria-haspopup={agents ? "menu" : undefined}
            aria-expanded={agents ? choices !== null : undefined}
            aria-busy={asking ? true : undefined}
            data-open={choices !== null ? "" : undefined}
            onClick={add}
          >
            <Icon name="plus" size={13} />
          </button>
          <button type="button" className="sb-btn sb-space-fill" tabIndex={-1} aria-hidden="true" onClick={choose}>
            <GitMarks row={row} />
            {row.chip ? <Waiting count={row.waiting} title="Waiting on you" plain /> : null}
            {expandable ? <Chevron collapsed={row.collapsed} /> : null}
          </button>
        </div>
      }
    >
      {choices === null ? (
        <Menu label={`Workspace ${space.name}`} items={items} onSelect={act} />
      ) : (
        <Menu label={`New in ${space.name}`} items={addItems(choices)} onSelect={pickAdd} />
      )}
    </Popover>
  );
}

/** A name typed in place: Enter keeps it, Escape or leaving the field gives it up. */
function RenameField({
  name,
  label,
  max = 64,
  onDone,
}: {
  name: string;
  label: string;
  /** The longest name, in characters. */
  max?: number;
  onDone: (to: string | null) => void;
}) {
  const [value, setValue] = useState(name);
  const field = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const finish = (to: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(to);
  };
  return (
    <input
      ref={field}
      className="sb-rename"
      aria-label={label}
      value={value}
      maxLength={max}
      spellCheck={false}
      onChange={(event) => setValue(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          const to = value.trim();
          finish(to === "" || to === name ? null : to);
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          finish(null);
        }
      }}
      onBlur={() => finish(null)}
    />
  );
}

/** What an agent's or a terminal's menu offers. */
type ItemAction = "rename" | "unname" | "pin";

function ItemRow({ row }: { row: ItemRowData }) {
  const { run } = useSide();
  const { setUi, now, snapshot } = useRows();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { item } = row;
  const agent = item.type === "agent";
  // An agent is named through Coding agents, which keeps the name: a terminal has its tab's.
  const nameable = agent && snapshot.agents === "on";
  const items: { id: ItemAction; label: string }[] = [
    ...(nameable ? [{ id: "rename" as const, label: "Rename…" }] : []),
    ...(nameable && item.named === true ? [{ id: "unname" as const, label: "Use the agent's name" }] : []),
    { id: "pin", label: row.pinned ? "Unpin" : "Pin" },
  ];
  const act = (id: string) => {
    setMenu(false);
    switch (id as ItemAction) {
      case "rename":
        setRenaming(true);
        break;
      case "unname":
        run(CALLS.renameSession, { key: item.key, title: null });
        break;
      case "pin":
        run(CALLS.pin, { key: item.key, on: !row.pinned });
        break;
    }
  };
  const keyed = (event: KeyboardEvent) => {
    if (event.key === "F2" && nameable) {
      event.preventDefault();
      setRenaming(true);
    } else if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      event.preventDefault();
      setMenu(true);
    }
  };
  const reviewing = useReviewPress(row.review);
  const pick = () => {
    setUi(() => ({ chosen: null }));
    if (reviewing !== null) reviewing();
    else if (item.pane !== undefined) run(CALLS.activate, { pane: item.pane });
  };
  const context = (event: MouseEvent) => {
    event.preventDefault();
    setMenu(true);
  };
  // A row ready for review says so in place of its time.
  const time = agent && row.time && row.review?.mark !== "ready" ? ago(item.since, now) : null;
  return (
    <Popover
      open={menu}
      onClose={() => setMenu(false)}
      label="Session"
      className="sb-menu"
      anchor={
        <div className="sb-line sb-item" data-selected={row.selected ? "" : undefined} onContextMenu={context}>
          <Guide depth={row.depth} />
          {renaming ? (
            <span className="sb-item-main sb-renaming">
              <Tile item={item} />
              <RenameField
                name={item.title}
                label={`New name for ${item.title}`}
                max={120}
                onDone={(to) => {
                  setRenaming(false);
                  if (to !== null) run(CALLS.renameSession, { key: item.key, title: to });
                }}
              />
            </span>
          ) : (
            <button
              type="button"
              className="sb-btn sb-item-main"
              aria-current={row.selected ? "true" : undefined}
              aria-pressed={row.review?.picked === true ? true : undefined}
              data-picked={row.review?.picked === true ? "" : undefined}
              disabled={item.pane === undefined && reviewing === null}
              title={item.pane === undefined ? `${item.title} is shown in no pane` : item.title}
              aria-haspopup="menu"
              onClick={pick}
              onKeyDown={keyed}
            >
              <Tile item={item} />
              <span className="sb-title">
                <span className={`sb-ellipsis${agent ? "" : " sb-mono sb-term-title"}`}>{item.title}</span>
                {row.sub === undefined ? null : <span className="sb-ellipsis sb-sub">{row.sub}</span>}
              </span>
              {row.pinned ? (
                <span className="sb-pin" aria-label="Pinned">
                  <Icon name="pin" size={12} />
                </span>
              ) : null}
              {time === null ? null : <span className="sb-mono sb-time">{time}</span>}
              {row.needsYou ? <span className="sb-needs">Needs you</span> : null}
              <ReviewMark review={row.review} />
              {agent ? <Glyph state={item.state} size={item.state === "done" ? 8 : 10} /> : null}
            </button>
          )}
          {row.subsOpen === null ? null : (
            <button
              type="button"
              className="sb-btn sb-subs"
              aria-expanded={row.subsOpen}
              aria-label={row.subsOpen ? "Hide subagents" : "Show subagents"}
              title={row.subsOpen ? "Hide subagents" : "Show subagents"}
              onClick={() => setUi((before) => ({ expanded: { ...before.expanded, [item.key]: !before.expanded[item.key] } }))}
            >
              <Chevron collapsed={!row.subsOpen} />
            </button>
          )}
        </div>
      }
    >
      <Menu label="Session" items={items} onSelect={act} />
    </Popover>
  );
}

function SubRow({ row }: { row: Extract<Row, { type: "sub" }> }) {
  const { run } = useSide();
  const { now } = useRows();
  const sub: Sub = row.sub;
  const time = row.time && row.review?.mark !== "ready" ? ago(sub.since, now) : null;
  const pane = row.parent.pane;
  const reviewing = useReviewPress(row.review);
  return (
    <div className="sb-line sb-subrow">
      <Guide depth={row.depth} />
      <button
        type="button"
        className="sb-btn sb-item-main"
        disabled={pane === undefined && reviewing === null}
        aria-pressed={row.review?.picked === true ? true : undefined}
        data-picked={row.review?.picked === true ? "" : undefined}
        title={`${sub.title}, a subagent of ${row.parent.title}`}
        onClick={() => {
          if (reviewing !== null) reviewing();
          else if (pane !== undefined) run(CALLS.activate, { pane });
        }}
      >
        <Tile item={row.parent} />
        <span className="sb-title">
          <span className="sb-ellipsis">{sub.title}</span>
        </span>
        {time === null ? null : <span className="sb-mono sb-time">{time}</span>}
        <ReviewMark review={row.review} />
        <Glyph state={sub.state} size={sub.state === "done" ? 8 : 10} />
      </button>
    </div>
  );
}

/** An agent asked to review, under what it reviews: working, or done with its findings. */
function ReviewerRow({ row }: { row: Extract<Row, { type: "reviewer" }> }) {
  const { run } = useSide();
  const { reviewer } = row;
  const press = () => {
    if (reviewer.state === "done" && reviewer.first !== undefined) run(CALLS.openFinding, { path: reviewer.first });
    else run(CALLS.activate, { pane: reviewer.pane });
  };
  return (
    <div className="sb-line sb-reviewer">
      <Guide depth={row.depth} />
      <span className="sb-reviewer-gap" />
      <button
        type="button"
        className="sb-btn sb-item-main"
        title={reviewer.state === "work" ? `${reviewer.kindLabel} is reviewing: show its chat` : reviewer.title}
        onClick={press}
      >
        <Avatar tile={reviewer.tile} label={reviewer.kindLabel} />
        <span className="sb-title">
          <span className="sb-ellipsis">{reviewer.title}</span>
        </span>
        {reviewer.state === "work" ? (
          <span className="sb-reviewing" title="Reviewing" />
        ) : reviewer.state === "done" ? (
          <span className="sb-findings" title="Findings">
            {reviewer.findings}
          </span>
        ) : (
          <span className="sb-findings" data-failed="" title="No findings could be read">
            ?
          </span>
        )}
      </button>
    </div>
  );
}
