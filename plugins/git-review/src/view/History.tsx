/**
 * The history: the commits of every branch, newest first, with the graph of how they
 * join drawn beside them. A commit opens to the files it changed, and a file there is
 * shown in the review as that commit changed it.
 */

import { useEffect, useMemo, useState } from "react";

import { type Args, CALLS, type Commit, type FileEntry, type HistoryPage } from "../shared.ts";
import { ago, graph, type GraphRow, refOf, splitPath } from "./model.ts";
import { StatusLetter } from "./Review.tsx";
import { useReview } from "./store.tsx";

const PAGE = 200;
const LANE = 10;
const ROW = 30;
const LEFT = 12;

/** The colours lanes take in turn: the window's own. */
const LANES = [
  "var(--lume-color-status-info)",
  "var(--lume-color-accent)",
  "var(--lume-color-tab-orange)",
  "var(--lume-color-tab-purple)",
  "var(--lume-color-tab-pink)",
  "var(--lume-color-tab-teal)",
];

const colour = (lane: number) => LANES[lane % LANES.length] ?? LANES[0];
const x = (lane: number) => LEFT + lane * LANE;

function Graph({ row, first }: { row: GraphRow; first: boolean }) {
  const mid = ROW / 2;
  const width = LEFT + Math.min(row.width, 8) * LANE + 4;
  const at = x(row.lane);
  return (
    <svg className="rv-g" width={width} height={ROW} aria-hidden="true">
      {row.through.map((lane) => (
        <line
          key={`t${lane}`}
          x1={x(lane)}
          x2={x(lane)}
          y1={0}
          y2={ROW}
          stroke={colour(lane)}
          strokeWidth={2}
        />
      ))}
      {row.into.map((lane) =>
        lane === row.lane ? (
          first ? null : (
            <line
              key={`i${lane}`}
              x1={at}
              x2={at}
              y1={0}
              y2={mid}
              stroke={colour(lane)}
              strokeWidth={2}
            />
          )
        ) : (
          <path
            key={`i${lane}`}
            d={`M${x(lane)} 0 C${x(lane)} ${mid} ${at} ${mid / 2} ${at} ${mid}`}
            fill="none"
            stroke={colour(lane)}
            strokeWidth={2}
          />
        ),
      )}
      {row.out.map((lane) =>
        lane === row.lane ? (
          <line
            key={`o${lane}`}
            x1={at}
            x2={at}
            y1={mid}
            y2={ROW}
            stroke={colour(lane)}
            strokeWidth={2}
          />
        ) : (
          <path
            key={`o${lane}`}
            d={`M${at} ${mid} C${at} ${ROW} ${x(lane)} ${mid} ${x(lane)} ${ROW}`}
            fill="none"
            stroke={colour(lane)}
            strokeWidth={2}
          />
        ),
      )}
      <circle
        cx={at}
        cy={mid}
        r={4}
        fill={colour(row.lane)}
        stroke="var(--lume-color-card)"
        strokeWidth={2}
      />
    </svg>
  );
}

function CommitFiles({ commit }: { commit: Commit }) {
  const { call, run, snapshot } = useReview();
  const [files, setFiles] = useState<readonly FileEntry[] | null>(null);
  useEffect(() => {
    call<FileEntry[]>(CALLS.commitFiles, { hash: commit.hash }).then(setFiles, () => setFiles([]));
  }, [call, commit.hash]);
  if (files === null) return null;
  if (files.length === 0) return <div className="rv-dim rv-emptyrow">It changed no files.</div>;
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
            style={{ paddingLeft: 38 }}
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

export function History() {
  const { call, snapshot } = useReview();
  const [commits, setCommits] = useState<readonly Commit[]>([]);
  const [more, setMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const head = snapshot.repository?.head ?? "";
  const root = snapshot.repository?.root ?? "";

  // Read again when the branch moves: a commit was made, undone, pulled or switched to.
  useEffect(() => {
    let current = true;
    call<HistoryPage>(CALLS.history, { limit: PAGE } satisfies Args["history"]).then(
      (page) => {
        if (!current) return;
        setCommits(page.commits);
        setMore(page.more);
        setLoaded(true);
      },
      () => setLoaded(true),
    );
    return () => {
      current = false;
    };
  }, [call, head, root, snapshot.repository?.branch]);

  const rows = useMemo(() => graph(commits), [commits]);
  const now = Math.floor(Date.now() / 1000);
  const older = () =>
    call<HistoryPage>(CALLS.history, {
      skip: commits.length,
      limit: PAGE,
    } satisfies Args["history"]).then(
      (page) => {
        setCommits((before) => [...before, ...page.commits]);
        setMore(page.more);
      },
      () => undefined,
    );

  return (
    <div className="rv-tree rv-history">
      {loaded && commits.length === 0 && <div className="rv-dim rv-emptyrow">No commits yet.</div>}
      {commits.map((commit, at) => {
        const row = rows[at];
        if (!row) return null;
        const refs = commit.refs.map(refOf);
        return (
          <div key={commit.hash}>
            <button
              type="button"
              className="rv-hrow"
              aria-expanded={open === commit.hash}
              title={`${commit.short} · ${commit.author}`}
              onClick={() => setOpen(open === commit.hash ? null : commit.hash)}
            >
              <Graph row={row} first={at === 0} />
              {refs.map((ref) => (
                <span className="rv-ref" data-kind={ref.kind} key={`${ref.kind}:${ref.name}`}>
                  {ref.name}
                </span>
              ))}
              <span className="rv-hm">{commit.subject}</span>
              <span className="rv-dim">{ago(commit.time, now)}</span>
            </button>
            {open === commit.hash && <CommitFiles commit={commit} />}
          </div>
        );
      })}
      {more && (
        <button type="button" className="rv-btn rv-ghost rv-older" onClick={() => void older()}>
          Older commits
        </button>
      )}
    </div>
  );
}
