/**
 * The sidebar, in one of two layouts. In a tab: a header with the Workspaces and Agents
 * tabs, then the rows of the one on show. Split: the workspaces' names above, and below a
 * divider the sessions of the one picked, or every agent. Each machine lists its
 * workspaces, and each open workspace what runs in it.
 */

import { Menu, Popover, useViewState } from "@lume/plugin-kit";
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

import { CALLS, type Item, type ItemState, type Settings, type Snapshot, type Sub } from "../shared.ts";
import { Icon, type IconName } from "./icons.tsx";
import {
  agentCounts,
  agentRows,
  ago,
  EMPTY_UI,
  heightOf,
  type ItemRow as ItemRowData,
  mostUrgent,
  type Row,
  sessionsTitle,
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

function Waiting({ count, title }: { count: number; title: string }) {
  return (
    <span className="sb-waiting" title={title}>
      <span className="sb-dot" />
      {count}
    </span>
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

const TILE_ICONS: Readonly<Record<string, IconName>> = { claude: "sparkle", codex: "bolt", local: "cube" };

/** The small square that says what runs in a row: an agent's mark, or a terminal's prompt. */
function Tile({ item }: { item: Item }) {
  if (item.type === "term") {
    return (
      <span className="sb-kind" title="Terminal">
        <Icon name="prompt" size={12} />
      </span>
    );
  }
  const tile = item.tile ?? "other";
  const icon = TILE_ICONS[tile];
  return (
    <span className={`sb-kind sb-tile-${tile}`} title={item.kindLabel}>
      {icon === undefined ? <span className="sb-tile-letter">{[...(item.kindLabel ?? "?")][0]?.toUpperCase()}</span> : <Icon name={icon} size={11} weight={2.2} />}
    </span>
  );
}

export function Sidebar() {
  const { snapshot, problem } = useSide();
  const [kept, setKept] = useViewState<Kept>({ ...EMPTY_UI, tab: "spaces", top: null });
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
      const adds = host.adds && host.kind !== "ssh" && host.kind !== "wsl";
      return (
        <div className="sb-space-row sb-host">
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
          <span className="sb-mono sb-meta">{host.meta}</span>
        </div>
      );
    }
    case "option": {
      const { host, option } = row;
      const pick = () => {
        setUi(() => ({ menu: null }));
        if (option === "folder") run(CALLS.openFolder);
        else run(CALLS.emptyWorkspace, { host: host.id });
      };
      return (
        <button type="button" className="sb-btn sb-option" data-first={row.first ? "" : undefined} data-last={row.last ? "" : undefined} onClick={pick}>
          <span className="sb-option-icon">
            <Icon name={option === "folder" ? "folder" : "plus-square"} size={15} />
          </span>
          <span className="sb-option-text">
            <span className="sb-option-label">{option === "folder" ? "Open folder…" : "Empty workspace"}</span>
            <span className="sb-option-hint">{option === "folder" ? `A folder on ${host.label} becomes a workspace` : "Starts with one terminal"}</span>
          </span>
          {option === "folder" ? <span className="sb-mono sb-key">{ON_MAC ? "⌘O" : "Ctrl O"}</span> : null}
        </button>
      );
    }
    case "space": {
      const { host, space } = row;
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
      const sessions = snapshot.agents === "on" && space.rex === undefined;
      const addLabel = `${sessions ? "New session" : "New terminal"} in ${space.name} on ${host.label}`;
      const add = () => {
        if (space.rex !== undefined) run(CALLS.showRex, { host: space.rex.host });
        else run(sessions ? CALLS.newSession : CALLS.newTerminal, { name: space.name });
      };
      const tint = `var(--sb-tint-${space.tint})`;
      const expandable = !row.split && space.open && space.rex === undefined;
      return (
        <div
          className="sb-space-row sb-space"
          data-closed={space.open ? undefined : ""}
          data-current={!row.split && space.current ? "" : undefined}
          data-picked={row.picked ? "" : undefined}
        >
          <button
            type="button"
            className="sb-btn sb-space-name"
            aria-expanded={expandable ? !row.collapsed : undefined}
            aria-current={row.picked ? "true" : undefined}
            title={space.open ? space.name : `Open ${space.name}`}
            onClick={choose}
          >
            <span className="sb-letter" style={{ color: tint, background: `color-mix(in srgb, ${tint} 18%, transparent)` }}>
              {space.letter}
            </span>
            <span className="sb-ellipsis">{space.name}</span>
          </button>
          <button type="button" className="sb-btn sb-add sb-add-space" aria-label={addLabel} title={addLabel} onClick={add}>
            <Icon name="plus" size={13} />
          </button>
          <button type="button" className="sb-btn sb-space-fill" tabIndex={-1} aria-hidden="true" onClick={choose}>
            {row.chip ? <Waiting count={row.waiting} title="Waiting on you" /> : null}
            {expandable ? <Chevron collapsed={row.collapsed} /> : null}
          </button>
        </div>
      );
    }
    case "item":
      return <ItemRow row={row} />;
    case "sub":
      return <SubRow row={row} />;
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
                {row.count} quiet <span className="sb-muted">· done or idle</span>
              </>
            )}
          </button>
        </div>
      );
  }
}

function ItemRow({ row }: { row: ItemRowData }) {
  const { run } = useSide();
  const { setUi, now } = useRows();
  const [menu, setMenu] = useState(false);
  const { item } = row;
  const agent = item.type === "agent";
  const pick = () => {
    setUi(() => ({ chosen: null }));
    if (item.pane !== undefined) run(CALLS.activate, { pane: item.pane });
  };
  const context = (event: MouseEvent) => {
    event.preventDefault();
    setMenu(true);
  };
  const time = agent && row.time ? ago(item.since, now) : null;
  return (
    <Popover
      open={menu}
      onClose={() => setMenu(false)}
      label="Session"
      className="sb-menu"
      anchor={
        <div className="sb-line sb-item" data-selected={row.selected ? "" : undefined} onContextMenu={context}>
          <Guide depth={row.depth} />
          <button
            type="button"
            className="sb-btn sb-item-main"
            aria-current={row.selected ? "true" : undefined}
            disabled={item.pane === undefined}
            title={item.pane === undefined ? `${item.title} is shown in no pane` : item.title}
            onClick={pick}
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
            {row.needsYou ? <span className="sb-needs">Needs you</span> : null}
            {time === null ? null : <span className="sb-mono sb-time">{time}</span>}
            {agent ? <Glyph state={item.state} size={item.state === "done" ? 8 : 10} /> : null}
          </button>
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
      <Menu
        label="Session"
        items={[{ id: "pin", label: row.pinned ? "Unpin" : "Pin" }]}
        onSelect={() => {
          setMenu(false);
          run(CALLS.pin, { key: item.key, on: !row.pinned });
        }}
      />
    </Popover>
  );
}

function SubRow({ row }: { row: Extract<Row, { type: "sub" }> }) {
  const { run } = useSide();
  const { now } = useRows();
  const sub: Sub = row.sub;
  const time = row.time ? ago(sub.since, now) : null;
  const pane = row.parent.pane;
  return (
    <div className="sb-line sb-subrow">
      <Guide depth={row.depth} />
      <button
        type="button"
        className="sb-btn sb-item-main"
        disabled={pane === undefined}
        title={`${sub.title}, a subagent of ${row.parent.title}`}
        onClick={() => {
          if (pane !== undefined) run(CALLS.activate, { pane });
        }}
      >
        <span className="sb-title">
          <span className="sb-ellipsis">{sub.title}</span>
        </span>
        {time === null ? null : <span className="sb-mono sb-time">{time}</span>}
        <Glyph state={sub.state} size={sub.state === "done" ? 8 : 10} />
      </button>
    </div>
  );
}
