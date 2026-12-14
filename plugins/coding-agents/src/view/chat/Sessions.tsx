/**
 * The agent's sessions, to search and open one in the chat: newest first, by when each
 * was last at work, in the chat's folder or in all of them. A session that another tab
 * has open says so, and is shown from there or gone to rather than opened a second
 * time: two copies of one session write over each other.
 */

import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { Meta, OpenHow, SessionRow, SessionScope } from "../../shared.ts";
import { cx, Icon, said, Spinner } from "../common.tsx";
import { Menu } from "./pickers/Menu.tsx";
import { marked } from "./pickers/models.ts";
import type { ChatActions } from "./store.ts";

/** The most pages read while searching, for sessions further back. */
const SEARCH_PAGES = 10;
/** How near the end of the list the next page is read. */
const MORE_PX = 160;
/** How much of the list's end fades while there is more below it. */
const FADE_PX = 24;
const DAY_MS = 86_400_000;

type Group = "Today" | "Yesterday" | "This week" | "Older";
const GROUPS: readonly Group[] = ["Today", "Yesterday", "This week", "Older"];

/** When a session was last at work, as a time, where the agent says. */
function timeOf(row: SessionRow): number | undefined {
  const at = row.updatedAt === undefined ? Number.NaN : Date.parse(row.updatedAt);
  return Number.isFinite(at) ? at : undefined;
}

/** The start of a time's day, where the user is. */
function dayOf(at: Date): number {
  return new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
}

function groupOf(at: number | undefined, now: Date): Group {
  if (at === undefined) return "Older";
  const today = dayOf(now);
  if (at >= today) return "Today";
  if (at >= today - DAY_MS) return "Yesterday";
  if (at >= today - 6 * DAY_MS) return "This week";
  return "Older";
}

/** How long ago, as people say it: just now, 5 min ago, 3 h ago, 4 d ago, Mar 2. */
function ago(at: number | undefined, now: Date): string {
  if (at === undefined) return "";
  const seconds = Math.max(0, Math.round((now.getTime() - at) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  // Days are counted by the calendar, as the groups are: what was yesterday is a day ago.
  const then = new Date(at);
  const days = Math.round((dayOf(now) - dayOf(then)) / DAY_MS);
  if (days < 7) return `${Math.max(1, days)} d ago`;
  return then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

/** The last part of a folder's path. */
function folderName(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Whether a session is one that is searched for: by its title, the start of its id, or its folder. */
function matches(row: SessionRow, query: string, folders: boolean): boolean {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return true;
  return (
    (row.title ?? "").toLowerCase().includes(wanted) ||
    row.id.toLowerCase().startsWith(wanted) ||
    (folders && row.cwd.toLowerCase().includes(wanted))
  );
}

/** Something that waits on the user's say before a session is opened. */
interface Asking {
  readonly id: string;
  readonly how: OpenHow;
}

export function Sessions({
  meta,
  actions,
  onClose,
  entered,
  leaving,
}: {
  meta: Meta;
  actions: ChatActions;
  onClose(): void;
  entered: boolean;
  leaving: boolean;
}) {
  const [scope, setScope] = useState<SessionScope>("folder");
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<readonly SessionRow[]>([]);
  const [next, setNext] = useState<string | undefined>(undefined);
  const [pages, setPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [mark, setMark] = useState<string | null>(null);
  /** The row of a session a terminal has, opened to say where to go. */
  const [unfolded, setUnfolded] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  /** Counts the times the list was begun again, to drop the answers of an earlier one. */
  const round = useRef(0);
  /** The page being read, by its cursor: it is asked for once. */
  const reading = useRef<string | null>(null);
  /** Where the pointer last was, to tell its moving from the list moving under it. */
  const pointer = useRef({ x: -1, y: -1 });
  const working = meta.phase === "working";
  const following = meta.follow !== undefined;

  const read = useCallback(
    (cursor?: string) => {
      const mine = round.current;
      const key = cursor ?? "";
      if (reading.current === key) return;
      reading.current = key;
      setLoading(true);
      const done = () => {
        if (reading.current === key) reading.current = null;
      };
      actions.sessions(scope, cursor).then(
        (page) => {
          if (round.current !== mine) return;
          done();
          setRows((before) => {
            if (cursor === undefined) return page.rows;
            const had = new Set(before.map((row) => row.id));
            return [...before, ...page.rows.filter((row) => !had.has(row.id))];
          });
          setNext(page.next);
          setPages((count) => (cursor === undefined ? 1 : count + 1));
          setLoading(false);
        },
        (error: unknown) => {
          if (round.current !== mine) return;
          done();
          setFailed(said(error));
          setLoading(false);
        },
      );
    },
    [actions, scope],
  );

  // Begun again for each scope: what was read of the other is dropped.
  useEffect(() => {
    round.current += 1;
    reading.current = null;
    setRows([]);
    setNext(undefined);
    setPages(0);
    setFailed(null);
    setMark(null);
    setUnfolded(null);
    setAsking(null);
    read();
  }, [read]);

  useEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);

  // A search looks further back, a page at a time, as far as is sensible.
  useEffect(() => {
    if (query.trim() === "" || loading || next === undefined || pages >= SEARCH_PAGES || failed !== null) return;
    read(next);
  }, [query, loading, next, pages, failed, read]);

  const now = new Date();
  const shown = useMemo(
    () =>
      rows
        .filter((row) => matches(row, query, scope === "all"))
        .map((row) => ({ row, at: timeOf(row) }))
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0)),
    [rows, query, scope],
  );
  const groups = useMemo(() => {
    const today = new Date();
    return GROUPS.map((group) => ({ group, items: shown.filter((item) => groupOf(item.at, today) === group) })).filter(
      (one) => one.items.length > 0,
    );
  }, [shown]);
  const order = useMemo(() => groups.flatMap((one) => one.items.map((item) => item.row)), [groups]);
  const at = order.find((row) => row.id === mark) ?? order[0] ?? null;

  const fade = () => {
    const element = list.current;
    if (!element) return;
    const left = element.scrollHeight - element.scrollTop - element.clientHeight;
    element.style.setProperty("--fb", `${Math.max(0, Math.min(FADE_PX, left))}px`);
  };

  /** The next page is read once the end of the list is near, or in sight. */
  const more = () => {
    const element = list.current;
    fade();
    if (!element || next === undefined || loading || failed !== null) return;
    if (element.scrollHeight - element.scrollTop - element.clientHeight < MORE_PX) read(next);
  };

  useLayoutEffect(more, [rows, next, loading]);

  useLayoutEffect(() => {
    if (at === null) return;
    list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(at.id)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at?.id]);

  const open = async (row: SessionRow, how: OpenHow, stop: boolean) => {
    setOpening(row.id);
    setFailed(null);
    try {
      await actions.openPast(row, how, stop);
      onClose();
    } catch (error) {
      setFailed(said(error));
      setAsking(null);
    } finally {
      setOpening(null);
    }
  };

  /** Opens a session the way it can be: or asks first, where a turn would be stopped for it. */
  const openOrAsk = (row: SessionRow, how: OpenHow) => {
    if (working && how !== "share") {
      setAsking({ id: row.id, how });
      return;
    }
    void open(row, how, false);
  };

  const press = (row: SessionRow) => {
    if (opening !== null) return;
    setMark(row.id);
    setAsking(null);
    if (row.holder?.kind === "terminal") {
      setUnfolded((before) => (before === row.id ? null : row.id));
      return;
    }
    setUnfolded(null);
    if (row.current && !following) {
      onClose();
      return;
    }
    openOrAsk(row, row.holder?.kind === "chat" ? "share" : "load");
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (order.length === 0) return;
      const index = at === null ? -1 : order.findIndex((row) => row.id === at.id);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setMark(order[(index + step + order.length) % order.length]?.id ?? null);
      return;
    }
    if (event.key === "Enter" && event.target === field.current) {
      event.preventDefault();
      if (at !== null) press(at);
      return;
    }
    if (event.key === "Escape") {
      // What is open inside goes first, then what was typed; the list goes with the next press.
      if (asking !== null || unfolded !== null) {
        event.preventDefault();
        event.stopPropagation();
        setAsking(null);
        setUnfolded(null);
      } else if (query !== "") {
        event.preventDefault();
        event.stopPropagation();
        setQuery("");
      }
    }
  };

  const chip = (row: SessionRow) => {
    if (row.current) return <span className="ca-spc cur">{following ? "Following" : "Current"}</span>;
    if (row.holder?.kind === "chat") return <span className="ca-spc">Open in another tab</span>;
    if (row.holder?.kind === "terminal") {
      return (
        <span className="ca-spc term" title={row.holder.title ? `In the terminal “${row.holder.title}”` : undefined}>
          <Icon name="terminal" size={11} />
          In a terminal
        </span>
      );
    }
    return null;
  };

  const draw = (row: SessionRow, time: number | undefined) => {
    const title = row.title ?? "";
    const holder = row.holder;
    return (
      <div key={row.id} className={cx("ca-spr", unfolded === row.id && "open")}>
        <button
          type="button"
          className="ca-spi"
          id={`ca-sp-${row.id}`}
          data-id={row.id}
          role="option"
          aria-selected={row.id === at?.id}
          aria-expanded={holder?.kind === "terminal" ? unfolded === row.id : undefined}
          tabIndex={-1}
          title={title !== "" ? title : row.id}
          onPointerMove={(event) => {
            if (event.clientX === pointer.current.x && event.clientY === pointer.current.y) return;
            pointer.current = { x: event.clientX, y: event.clientY };
            if (row.id !== at?.id) setMark(row.id);
          }}
          onClick={() => press(row)}
        >
          <span className="ca-spt">
            <span className={cx("ca-spn", title === "" && "none")}>
              {title === ""
                ? "Untitled session"
                : marked(title, query).map((piece, index) => (piece.hit ? <mark key={index}>{piece.text}</mark> : piece.text))}
            </span>
            <span className="ca-spm">
              {time !== undefined ? <span>{ago(time, now)}</span> : null}
              {scope === "all" ? (
                <span className="ca-spf" title={row.cwd}>
                  <Icon name="folder" size={11} />
                  {folderName(row.cwd)}
                </span>
              ) : null}
            </span>
          </span>
          {chip(row)}
          {opening === row.id ? <Spinner size={12} /> : null}
        </button>
        {unfolded === row.id && holder?.kind === "terminal" ? (
          <div className="ca-spx">
            <span className="ca-spxt">
              {row.current
                ? "The chat follows this session as the terminal has it."
                : `${holder.title ? `The terminal “${holder.title}”` : "A terminal"} has this session. Go to it, or follow it here as it goes on there.`}
            </span>
            <span className="ca-spxa">
              {holder.pane !== undefined ? (
                <button
                  type="button"
                  className="ca-btn"
                  onClick={() => {
                    actions.goTo(holder.pane as string);
                    onClose();
                  }}
                >
                  <Icon name="terminal" />
                  Go to its tab
                </button>
              ) : null}
              {!row.current || !following ? (
                <button type="button" className="ca-btn primary" disabled={opening !== null} onClick={() => openOrAsk(row, "follow")}>
                  Follow here
                </button>
              ) : null}
            </span>
          </div>
        ) : null}
        {asking?.id === row.id ? (
          <div className="ca-spx warn" role="alert">
            <span className="ca-spxt">The agent is working. Stop its turn and open this session?</span>
            <span className="ca-spxa">
              <button type="button" className="ca-btn" onClick={() => setAsking(null)}>
                Cancel
              </button>
              <button type="button" className="ca-btn primary" disabled={opening !== null} onClick={() => void open(row, asking.how, true)}>
                Stop and open
              </button>
            </span>
          </div>
        ) : null}
      </div>
    );
  };

  const searching = query.trim() !== "";
  const lookedThrough = searching && next !== undefined && pages >= SEARCH_PAGES;
  return (
    <Menu side="right" label="Sessions" role="dialog" onClose={onClose} className="ca-sp" entered={entered} leaving={leaving}>
      <div className="ca-sproot" onKeyDown={onKey}>
        <div className="ca-sph">
          <label className="ca-mps">
            <Icon name="search" size={13} />
            <input
              ref={field}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setMark(null);
              }}
              placeholder={scope === "folder" ? "Search this folder's sessions" : "Search every session"}
              aria-label="Search the sessions"
              role="combobox"
              aria-expanded="true"
              aria-controls="ca-sp-list"
              aria-activedescendant={at ? `ca-sp-${at.id}` : undefined}
              autoComplete="off"
              spellCheck={false}
            />
            {loading && rows.length > 0 ? <Spinner size={12} /> : null}
          </label>
          <div className="ca-seg" role="group" aria-label="Which folders">
            <button type="button" aria-pressed={scope === "folder"} onClick={() => setScope("folder")} title={meta.cwd}>
              This folder
            </button>
            <button type="button" aria-pressed={scope === "all"} onClick={() => setScope("all")}>
              All folders
            </button>
          </div>
        </div>
        <div ref={list} id="ca-sp-list" className="ca-spl" role="listbox" aria-label="Sessions" onScroll={more}>
          {groups.map(({ group, items }) => (
            <div key={group} role="group" aria-label={group}>
              <div className="ca-mph" role="presentation">
                {group}
                <span className="ca-mpn">{items.length}</span>
              </div>
              {items.map((item) => draw(item.row, item.at))}
            </div>
          ))}
          {rows.length === 0 && loading ? (
            <div className="ca-mpe">
              <Spinner size={13} /> Reading the sessions…
            </div>
          ) : null}
          {!loading && failed === null && order.length === 0 ? (
            <div className="ca-mpe">
              {searching ? (
                <>
                  No session matches <b>{query.trim()}</b>
                </>
              ) : scope === "folder" ? (
                "No sessions in this folder yet."
              ) : (
                "No sessions yet."
              )}
            </div>
          ) : null}
          {lookedThrough ? <div className="ca-spmore">Looked through the newest {rows.length}. Scroll for more.</div> : null}
        </div>
        {failed !== null ? (
          <div className="ca-spe" role="alert">
            <span>{failed}</span>
            {rows.length === 0 ? (
              <button
                type="button"
                className="ca-btn"
                onClick={() => {
                  setFailed(null);
                  read();
                }}
              >
                Try again
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="ca-mpk" aria-hidden="true">
          <span>
            <span className="ca-kbd">↑↓</span> move
          </span>
          <span>
            <span className="ca-kbd">↵</span> open
          </span>
          <span>
            <span className="ca-kbd">Esc</span> {query !== "" ? "clear" : "close"}
          </span>
        </div>
      </div>
    </Menu>
  );
}
