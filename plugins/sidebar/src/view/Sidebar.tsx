/**
 * The sidebar: a header with the Workspaces and Agents tabs, then the rows of the one on
 * show. Each machine lists its workspaces, and each open workspace what runs in it.
 */

import { Menu, Popover, useViewState } from "@lume/plugin-kit";
import { type CSSProperties, type MouseEvent, useState } from "react";

import { CALLS, type Snapshot } from "../shared.ts";
import { Icon } from "./icons.tsx";
import { agentCounts, EMPTY_UI, type Row, type Ui, workspaceRows } from "./rows.ts";
import { useSide } from "./store.tsx";

/** What this view keeps across its restarts. */
interface Kept extends Ui {
  readonly tab: "spaces" | "agents";
}

const ON_MAC = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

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

export function Sidebar() {
  const { snapshot, problem } = useSide();
  const [kept, setKept] = useViewState<Kept>({ ...EMPTY_UI, tab: "spaces" });
  if (snapshot === null) return <div className="sb-root" />;
  const density = snapshot.settings.density;
  const { agents, waiting } = agentCounts(snapshot);
  const style = { "--sb-h": `${density === "comfortable" ? 34 : 28}px`, "--sb-fs": density === "comfortable" ? "13.5px" : "13px" } as CSSProperties;
  return (
    <div className="sb-root" style={style}>
      <div className="sb-head">
        <div className="sb-seg" role="group" aria-label="Sidebar view">
          <button
            type="button"
            className="sb-btn sb-seg-btn"
            aria-pressed={kept.tab === "spaces"}
            onClick={() => setKept((before) => ({ ...before, tab: "spaces" }))}
          >
            Workspaces
          </button>
          <button
            type="button"
            className="sb-btn sb-seg-btn"
            aria-pressed={kept.tab === "agents"}
            onClick={() => setKept((before) => ({ ...before, tab: "agents" }))}
          >
            Agents <span className="sb-count">{agents}</span>
          </button>
        </div>
        <span className="sb-spacer" />
        {waiting > 0 ? (
          <span className="sb-waiting" title="Agents waiting on you">
            <span className="sb-dot" />
            {waiting}
          </span>
        ) : null}
      </div>
      <div className="sb-scroll">
        {kept.tab === "spaces" ? (
          <Rows snapshot={snapshot} ui={kept} setUi={(change) => setKept((before) => ({ ...before, ...change(before) }))} />
        ) : (
          <div className="sb-empty">
            No agents yet.
            <span className="sb-muted">The agents you start are listed here, by what they are doing.</span>
          </div>
        )}
      </div>
      {problem === null ? null : (
        <div className="sb-problem" role="status">
          {problem}
        </div>
      )}
    </div>
  );
}

type SetUi = (change: (before: Ui) => Partial<Ui>) => void;

function Rows({ snapshot, ui, setUi }: { snapshot: Snapshot; ui: Ui; setUi: SetUi }) {
  const rows = workspaceRows(snapshot, ui);
  if (snapshot.hosts.length === 0) return <div className="sb-empty">Nothing to list yet.</div>;
  return (
    <div className="sb-rows">
      {rows.map((row) => (
        <RowView key={row.key} row={row} setUi={setUi} />
      ))}
    </div>
  );
}

function RowView({ row, setUi }: { row: Row; setUi: SetUi }) {
  const { run } = useSide();
  const toggle = (key: string) => setUi((before) => ({ collapsed: { ...before.collapsed, [key]: !before.collapsed[key] } }));
  switch (row.type) {
    case "section":
      return (
        <button type="button" className="sb-btn sb-section" aria-expanded={!row.collapsed} onClick={() => toggle("pinned")}>
          <Chevron collapsed={row.collapsed} />
          <span>{row.label}</span>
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
        <button
          type="button"
          className="sb-btn sb-option"
          data-first={row.first ? "" : undefined}
          data-last={row.last ? "" : undefined}
          onClick={pick}
        >
          <span className="sb-option-icon">
            <Icon name={option === "folder" ? "folder" : "plus-square"} size={15} />
          </span>
          <span className="sb-option-text">
            <span className="sb-option-label">{option === "folder" ? "Open folder…" : "Empty workspace"}</span>
            <span className="sb-option-hint">
              {option === "folder" ? `A folder on ${host.label} becomes a workspace` : "Starts with one terminal"}
            </span>
          </span>
          {option === "folder" ? <span className="sb-mono sb-key">{ON_MAC ? "⌘O" : "Ctrl O"}</span> : null}
        </button>
      );
    }
    case "space": {
      const { host, space } = row;
      const choose = () => {
        if (space.rex !== undefined) {
          if (!space.current) run(CALLS.showRex, { host: space.rex.host, session: space.rex.session });
          return;
        }
        if (!space.open) {
          run(CALLS.openWorkspace, { name: space.name });
          return;
        }
        toggle(space.key);
      };
      const addLabel = `New terminal in ${space.name} on ${host.label}`;
      const add = () => {
        if (space.rex !== undefined) run(CALLS.showRex, { host: space.rex.host });
        else run(CALLS.newTerminal, { name: space.name });
      };
      const tint = `var(--sb-tint-${space.tint})`;
      const expandable = space.open && space.rex === undefined;
      return (
        <div className="sb-space-row sb-space" data-closed={space.open ? undefined : ""} data-current={space.current ? "" : undefined}>
          <button
            type="button"
            className="sb-btn sb-space-name"
            aria-expanded={expandable ? !row.collapsed : undefined}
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
            {expandable ? <Chevron collapsed={row.collapsed} /> : null}
          </button>
        </div>
      );
    }
    case "item":
      return <ItemRow row={row} />;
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

function ItemRow({ row }: { row: Extract<Row, { type: "item" }> }) {
  const { run } = useSide();
  const [menu, setMenu] = useState(false);
  const { item } = row;
  const sub = row.inPinned ? row.space.name : item.sub;
  const pick = () => {
    if (item.pane !== undefined) run(CALLS.activate, { pane: item.pane });
  };
  const context = (event: MouseEvent) => {
    event.preventDefault();
    setMenu(true);
  };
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
            <span className="sb-kind" title="Terminal">
              <Icon name="prompt" size={12} />
            </span>
            <span className="sb-title">
              <span className="sb-ellipsis sb-mono sb-term-title">{item.title}</span>
              {sub === undefined ? null : <span className="sb-ellipsis sb-sub">{sub}</span>}
            </span>
            {row.pinned ? (
              <span className="sb-pin" aria-label="Pinned">
                <Icon name="pin" size={12} />
              </span>
            ) : null}
          </button>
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
