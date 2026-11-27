/**
 * The history: the commits of every branch, newest first, with the graph of how they
 * join drawn beside them. A commit opens to the files it changed, and a file there is
 * shown in the review as that commit changed it.
 *
 * However long the history is, the page holds only the rows that are on show and a few
 * around them, and the graph is one canvas drawn for the same stretch. Git's log is
 * read as git writes it, a stretch at a time as the list is scrolled, and each commit
 * is placed in the graph once.
 */

import { useTheme, useView } from "@lume/plugin-kit";
import {
  memo,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";

import { type Args, CALLS, type Commit, type FileEntry, type HistoryStream } from "../shared.ts";
import { Graph } from "./graph.ts";
import {
  LANE,
  LANE_TOKENS,
  PAD,
  paint,
  type Palette,
  ROW,
  rowAt,
  type Rows,
  topOf,
  widthOf,
} from "./graphPaint.ts";
import { LogReader } from "./log.ts";
import { ago, refOf, splitPath } from "./model.ts";
import { StatusLetter } from "./StatusLetter.tsx";
import { useReview } from "./store.tsx";

/** How many commits are asked for at a time. */
const PAGE = 2000;
/** How near the end of what was read the list is scrolled before more is asked for. */
const NEAR_END = 60;
/** How many rows are kept in the page above and below those on show. */
const OVERSCAN = 12;
/** How far the graph's canvas reaches above and below what is on show. */
const BUFFER = 600;
/** The share of the panel's width the graph takes at most, unless it is dragged wider. */
const GRAPH_SHARE = 0.45;
/** The space between the graph and a row's words. */
const GUTTER = 6;

/** What was read of the history. It grows in place; `useHistory` says when. */
interface Loaded {
  readonly commits: Commit[];
  readonly graph: Graph;
  /** The row of the commit that is checked out; -1 until it was read. */
  head: number;
  /** Whether git has more commits after these. */
  more: boolean;
}

function isHead(commit: Commit): boolean {
  return commit.refs.some((ref) => ref === "HEAD" || ref.startsWith("HEAD -> "));
}

/**
 * The history of the repository, read again whenever `key` changes. What was read
 * before stays on show until the first commits of the new reading are there.
 */
function useHistory(key: string): {
  readonly loaded: Loaded | null;
  readonly loading: boolean;
  /** Changes whenever more was read. */
  readonly version: number;
  /** Reads the next stretch, if there is one and nothing is being read. */
  older(): void;
} {
  const { call } = useReview();
  const view = useView();
  const [version, changed] = useReducer((count: number) => count + 1, 0);
  const state = useRef<{ run: number; loaded: Loaded | null; loading: boolean }>({
    run: 0,
    loaded: null,
    loading: false,
  });

  const read = useCallback(
    async (into: Loaded, run: number) => {
      const held = state.current;
      held.loading = true;
      changed();
      let got = 0;
      const take = (commits: readonly Commit[]) => {
        if (held.run !== run || commits.length === 0) return;
        for (const commit of commits) {
          const head = into.head === -1 && isHead(commit);
          if (head) into.head = into.commits.length;
          into.graph.add(commit.hash, commit.parents, head);
          into.commits.push(commit);
        }
        got += commits.length;
        held.loaded = into;
        changed();
      };
      try {
        const { grant } = await call<HistoryStream>(CALLS.history, {
          skip: into.commits.length,
          limit: PAGE,
        } satisfies Args["history"]);
        const stream = await view.streams.open(grant);
        const reader = new LogReader();
        stream.onData((piece) => {
          if (held.run !== run) stream.close();
          else take(reader.push(piece));
        });
        await stream.ended;
        take(reader.end());
        into.more = got >= PAGE;
      } catch {
        // The view has said what went wrong; what was read before stays.
        into.more = false;
      } finally {
        if (held.run === run) {
          held.loading = false;
          held.loaded = into;
          changed();
        }
      }
    },
    [call, view],
  );

  useEffect(() => {
    const held = state.current;
    const run = ++held.run;
    const graph = new Graph();
    graph.reserve();
    void read({ commits: [], graph, head: -1, more: false }, run);
    return () => {
      held.run += 1;
    };
  }, [read, key]);

  const older = useCallback(() => {
    const held = state.current;
    if (held.loaded === null || held.loading || !held.loaded.more) return;
    void read(held.loaded, held.run);
  }, [read]);

  return { loaded: state.current.loaded, loading: state.current.loading, version, older };
}

/** The window's colours as the canvas takes them, read from the page. */
function readPalette(from: HTMLElement): Palette {
  const root = getComputedStyle(document.documentElement);
  const lanes = LANE_TOKENS.map((token) => root.getPropertyValue(token).trim()).filter(
    (colour) => colour !== "",
  );
  let ground = "";
  for (let at: HTMLElement | null = from; at !== null && ground === ""; at = at.parentElement) {
    const colour = getComputedStyle(at).backgroundColor;
    if (colour !== "" && colour !== "transparent" && !/,\s*0\)$/.test(colour)) ground = colour;
  }
  return {
    lanes: lanes.length > 0 ? lanes : [root.color || "gray"],
    ground: ground || root.getPropertyValue("--lume-color-card").trim() || "black",
  };
}

function CommitFiles({ commit, pad }: { commit: Commit; pad: number }) {
  const { call, run, snapshot } = useReview();
  const [files, setFiles] = useState<readonly FileEntry[] | null>(null);
  useEffect(() => {
    call<FileEntry[]>(CALLS.commitFiles, { hash: commit.hash }).then(setFiles, () => setFiles([]));
  }, [call, commit.hash]);
  if (files === null) return null;
  if (files.length === 0) {
    return (
      <div className="rv-dim rv-emptyrow" style={{ paddingLeft: pad }}>
        It changed no files.
      </div>
    );
  }
  const shown = snapshot.shown;
  return (
    <>
      {files.map((file) => {
        const { dir, name } = splitPath(file.path);
        return (
          <div
            className="rv-trow"
            key={file.path}
            data-on={
              shown.kind === "commit" && shown.hash === commit.hash && shown.path === file.path
            }
            style={{ paddingLeft: pad }}
          >
            <StatusLetter file={file} />
            <button
              type="button"
              className="rv-tpick"
              title={file.path}
              onClick={() =>
                run(CALLS.show, { shown: { kind: "commit", hash: commit.hash, path: file.path } })
              }
            >
              <span className="rv-tn">{name}</span>
              {dir !== "" && <span className="rv-tdirm">{dir}</span>}
            </button>
            <span className="rv-lc">
              {file.added > 0 && <span className="rv-plus">+{file.added}</span>}
              {file.removed > 0 && <span className="rv-minus">−{file.removed}</span>}
            </span>
          </div>
        );
      })}
    </>
  );
}

const HistoryRow = memo(function HistoryRow({
  commit,
  row,
  top,
  pad,
  open,
  now,
  onToggle,
}: {
  commit: Commit;
  row: number;
  top: number;
  pad: number;
  open: boolean;
  now: number;
  onToggle: (hash: string, row: number) => void;
}) {
  return (
    <button
      type="button"
      className="rv-hrow"
      aria-expanded={open}
      title={`${commit.short} · ${commit.author} · ${new Date(commit.time * 1000).toLocaleString()}`}
      style={{ transform: `translateY(${top}px)`, paddingLeft: pad }}
      onClick={() => onToggle(commit.hash, row)}
    >
      {commit.refs.map((full) => {
        const ref = refOf(full);
        return (
          <span className="rv-ref" data-kind={ref.kind} key={full}>
            {ref.name}
          </span>
        );
      })}
      <span className="rv-hm">{commit.subject}</span>
      <span className="rv-dim">{ago(commit.time, now)}</span>
    </button>
  );
});

export function History() {
  const { snapshot } = useReview();
  const theme = useTheme();
  const repository = snapshot.repository;
  const { loaded, loading, version, older } = useHistory(
    // Read again when the branch moves: a commit was made, undone, pulled or switched to.
    `${repository?.machine ?? ""}\n${repository?.root ?? ""}\n${repository?.head ?? ""}\n${repository?.branch ?? ""}`,
  );

  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const files = useRef<HTMLDivElement>(null);
  const tile = useRef({ top: 0, height: 0, width: 0, scale: 0 });
  const palette = useRef<Palette | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [span, setSpan] = useState({ first: 0, last: 40 });
  const [open, setOpen] = useState<{ hash: string; row: number } | null>(null);
  const [gap, setGap] = useState(0);
  /** How many lanes the user dragged the graph to; theirs until they let it go again. */
  const [dragged, setDragged] = useState<number | null>(null);

  const commits = loaded?.commits;
  const count = commits?.length ?? 0;
  const graph = loaded?.graph;

  // The commit that is open is found again where a new reading has put it.
  const openRow = open !== null && commits?.[open.row]?.hash === open.hash ? open.row : -1;
  useEffect(() => {
    if (open === null || openRow !== -1 || !commits || loading) return;
    const row = commits.findIndex((commit) => commit.hash === open.hash);
    setOpen(row === -1 ? null : { hash: open.hash, row });
  }, [open, openRow, commits, loading, version]);

  const rows = useMemo<Rows>(
    () => ({ open: openRow, gap: openRow === -1 ? 0 : gap }),
    [openRow, gap],
  );
  const fit = Math.max(2, Math.floor((size.width * GRAPH_SHARE - PAD * 1.5) / LANE));
  const lanes = Math.max(1, Math.min(graph?.width ?? 1, dragged ?? fit));
  const graphWidth = widthOf(lanes);
  const pad = graphWidth + GUTTER;
  const total = topOf(rows, count) + (loading || loaded?.more ? ROW : 0);

  /** Draws the graph where the list is scrolled to, if what is drawn does not cover it. */
  const draw = useCallback(
    (all: boolean) => {
      const list = scroller.current;
      const surface = canvas.current;
      if (!list || !surface || !graph) return;
      const top = list.scrollTop;
      const tall = list.clientHeight;
      const scale = window.devicePixelRatio || 1;
      const drawn = tile.current;
      const covered =
        (drawn.top === 0 || top - BUFFER / 3 >= drawn.top) &&
        top + tall + BUFFER / 3 <= drawn.top + drawn.height;
      if (!all && covered && drawn.scale === scale) return;
      const next = {
        top: Math.max(0, Math.floor(top - BUFFER)),
        height: tall + 2 * BUFFER,
        width: graphWidth,
        scale,
      };
      const pixelsWide = Math.round(next.width * scale);
      const pixelsTall = Math.round(next.height * scale);
      if (surface.width !== pixelsWide || surface.height !== pixelsTall) {
        surface.width = pixelsWide;
        surface.height = pixelsTall;
        surface.style.width = `${next.width}px`;
        surface.style.height = `${next.height}px`;
      }
      surface.style.transform = `translateY(${next.top}px)`;
      tile.current = next;
      const context = surface.getContext("2d");
      if (!context) return;
      palette.current ??= readPalette(list);
      paint(context, graph, rows, next, palette.current, loaded?.head ?? -1);
    },
    [graph, graphWidth, rows, loaded],
  );

  /** Keeps the rows in the page, and what was read, ahead of where the list is. */
  const follow = useCallback(() => {
    const list = scroller.current;
    if (!list) return;
    const first = rowAt(rows, list.scrollTop);
    const last = rowAt(rows, list.scrollTop + list.clientHeight);
    setSpan((held) =>
      (first < held.first + 2 && held.first > 0) || last > held.last - 2
        ? { first: Math.max(0, first - OVERSCAN), last: last + OVERSCAN }
        : held,
    );
    if (last >= count - NEAR_END) older();
  }, [rows, count, older]);

  useLayoutEffect(() => {
    const list = scroller.current;
    if (!list) return undefined;
    const measure = () => setSize({ width: list.clientWidth, height: list.clientHeight });
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(list);
    return () => watching.disconnect();
  }, []);

  // The list of the open commit's files pushes what is below it down by its height.
  const openHash = openRow === -1 ? null : (open?.hash ?? null);
  useLayoutEffect(() => {
    const list = files.current;
    if (!list) {
      setGap(0);
      return undefined;
    }
    const measure = () => setGap(list.offsetHeight);
    measure();
    const watching = new ResizeObserver(measure);
    watching.observe(list);
    return () => watching.disconnect();
  }, [openHash]);

  // The window's colours changed: they are read again.
  useLayoutEffect(() => {
    palette.current = null;
  }, [theme]);

  useLayoutEffect(() => {
    draw(true);
    follow();
  }, [draw, follow, version, size, theme]);

  const onScroll = useCallback(() => {
    draw(false);
    follow();
  }, [draw, follow]);

  const toggle = useCallback((hash: string, row: number) => {
    setOpen((held) => (held?.hash === hash ? null : { hash, row }));
  }, []);

  const drag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const list = scroller.current;
    if (!list || !graph) return;
    const grip = event.currentTarget;
    grip.setPointerCapture(event.pointerId);
    const left = list.getBoundingClientRect().left;
    const most = Math.max(1, graph.width);
    const move = (moved: PointerEvent) => {
      const wanted = Math.round((moved.clientX - left - PAD * 1.5) / LANE);
      setDragged(Math.max(1, Math.min(most, wanted)));
    };
    const done = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", done);
      grip.removeEventListener("pointercancel", done);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", done);
    grip.addEventListener("pointercancel", done);
  };

  const now = Math.floor(Date.now() / 1000);
  const shown: ReactNode[] = [];
  if (commits) {
    const last = Math.min(count - 1, span.last);
    for (let row = Math.max(0, span.first); row <= last; row++) {
      const commit = commits[row];
      if (!commit) continue;
      shown.push(
        <HistoryRow
          key={commit.hash}
          commit={commit}
          row={row}
          top={topOf(rows, row)}
          pad={pad}
          open={row === openRow}
          now={now}
          onToggle={toggle}
        />,
      );
    }
  }
  const opened = openRow === -1 ? undefined : commits?.[openRow];

  return (
    <div className="rv-history" ref={scroller} onScroll={onScroll}>
      {loaded !== null && !loading && count === 0 && (
        <div className="rv-dim rv-emptyrow">No commits yet.</div>
      )}
      <div className="rv-hspace" style={{ height: total }}>
        <canvas className="rv-hgraph" ref={canvas} aria-hidden="true" />
        {shown}
        {opened && (
          <div className="rv-hfiles" ref={files} style={{ top: (openRow + 1) * ROW }}>
            <CommitFiles commit={opened} pad={pad} />
          </div>
        )}
        {(graph?.width ?? 0) > 2 && (
          <div
            className="rv-hgrip"
            style={{ left: graphWidth - 3 }}
            title="Drag to show more or less of the graph. Double-click to fit it."
            onPointerDown={drag}
            onDoubleClick={() => setDragged(null)}
          />
        )}
        {loading && count > 0 && (
          <div className="rv-dim rv-hmore" style={{ top: topOf(rows, count), paddingLeft: pad }}>
            Reading older commits…
          </div>
        )}
      </div>
    </div>
  );
}
