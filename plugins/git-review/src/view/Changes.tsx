/**
 * The Changes panel: the files that changed, staged and not, the stashes, the history,
 * and under them the box a commit is made from. Choosing a file shows it in the
 * review; a file's box stages it.
 */

import { Checkbox, type Checked, Menu, Popover } from "@lume/plugin-kit";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import {
  type Args,
  type Branch,
  CALLS,
  type Drafted,
  type FileEntry,
  samePlace,
  type Snapshot,
  type Stash,
} from "../shared.ts";
import { placeOfRepository } from "../host/recipients.ts";
import { History } from "./History.tsx";
import { Icon } from "./icons.tsx";
import { BlockedLines, NoRepository } from "./Problem.tsx";
import { ago, count, keyFor, matches, rowsOf, sourceOf, splitPath, stateOf, toReview } from "./model.ts";
import { ReviewedCard, SessionBar, SessionQueue, useSessionKeys } from "./sessions.tsx";
import { PullRequest } from "./PullRequest.tsx";
import { StatusLetter } from "./StatusLetter.tsx";
import { useReview, type Writing } from "./store.tsx";

/** A section's heading, which folds it away. */
function Section({
  label,
  count: shown,
  open,
  onToggle,
  box,
  children,
}: {
  label: string;
  count: number;
  open: boolean;
  onToggle: () => void;
  box?: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="rv-sec">
        <button type="button" className="rv-sech" aria-expanded={open} onClick={onToggle}>
          <span className="rv-chevw" data-closed={!open}>
            <Icon name="chevron-down" size={11} weight={2.2} />
          </span>
          {label}
        </button>
        {box}
        <span className="rv-secn">{shown}</span>
      </div>
      {open && children}
    </>
  );
}

function boxOf(files: readonly FileEntry[]): Checked {
  const staged = files.filter((file) => file.staged).length;
  return staged === 0 ? false : staged === files.length ? true : "mixed";
}

function FileRow({
  file,
  depth,
  tree,
  selected,
  snapshot,
}: {
  file: FileEntry;
  depth: number;
  tree: boolean;
  selected: boolean;
  snapshot: Snapshot;
}) {
  const { run } = useReview();
  const { dir, name } = splitPath(file.path);
  const state = stateOf(snapshot, file);
  const notes = snapshot.notes.filter(
    (note) => note.path === file.path && note.staged === file.staged && !note.resolved,
  ).length;
  return (
    <div
      className="rv-trow"
      data-on={selected}
      data-deleted={file.status === "D"}
      data-untracked={file.untracked}
      style={{ paddingLeft: 6 + depth * 16 }}
    >
      <Checkbox
        checked={file.staged}
        label={`${file.staged ? "Unstage" : "Stage"} ${name}`}
        title={file.staged ? "Unstage" : "Stage"}
        onChange={(stage) =>
          run(stage ? CALLS.stage : CALLS.unstage, { paths: [file.path] } satisfies Args["paths"])
        }
      />
      <StatusLetter file={file} />
      <button
        type="button"
        className="rv-tpick"
        title={file.from ? `${file.from} → ${file.path}` : file.path}
        onClick={() =>
          run(CALLS.show, { shown: { kind: "file", path: file.path, staged: file.staged } })
        }
      >
        <span className="rv-tn">{name}</span>
        {!tree && dir !== "" && <span className="rv-tdirm">{dir}</span>}
      </button>
      {notes > 0 && (
        <span className="rv-tc" title={count(notes, "note")}>
          <Icon name="message" size={11} /> {notes}
        </span>
      )}
      {state === "accepted" && (
        <span className="rv-rm" data-tone="accept" title="Accepted">
          <Icon name="check" size={10} weight={2.8} />
        </span>
      )}
      {state === "rejected" && (
        <span className="rv-rm" data-tone="reject" title="Rejected">
          <Icon name="x" size={10} weight={2.6} />
        </span>
      )}
      {(state === "mixed" || state === "partial") && (
        <span className="rv-rm" data-tone="mixed" title="Partly reviewed" />
      )}
      <span className="rv-lc">
        {file.added > 0 && <span className="rv-plus">+{file.added}</span>}
        {file.removed > 0 && <span className="rv-minus">−{file.removed}</span>}
      </span>
    </div>
  );
}

function FileSection({
  label,
  files,
  tree,
  empty,
  snapshot,
  forceOpen,
}: {
  label: string;
  files: readonly FileEntry[];
  tree: boolean;
  empty: string | null;
  snapshot: Snapshot;
  forceOpen: boolean;
}) {
  const { run } = useReview();
  const [open, setOpen] = useState(true);
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const rows = useMemo(
    () => rowsOf(files, tree, forceOpen ? new Set() : closed, label),
    [files, tree, closed, label, forceOpen],
  );
  if (files.length === 0 && empty === null) return null;
  const stage = (paths: readonly string[], on: boolean) =>
    run(on ? CALLS.stage : CALLS.unstage, { paths } satisfies Args["paths"]);
  const all = boxOf(files);
  const shown = snapshot.shown;
  return (
    <Section
      label={label}
      count={files.length}
      open={open}
      onToggle={() => setOpen(!open)}
      box={
        files.length > 0 && (
          <Checkbox
            checked={all}
            label={`${all === true ? "Unstage" : "Stage"} all ${label.toLowerCase()}`}
            title={`${all === true ? "Unstage" : "Stage"} all ${label.toLowerCase()}`}
            onChange={() =>
              stage(
                files.map((file) => file.path),
                all !== true,
              )
            }
          />
        )
      }
    >
      {files.length === 0 && <div className="rv-dim rv-emptyrow">{empty}</div>}
      {rows.map((row) => {
        if (row.kind === "file") {
          return (
            <FileRow
              key={keyFor(row.file)}
              file={row.file}
              depth={row.depth}
              tree={tree}
              snapshot={snapshot}
              selected={shown.kind === "file" && keyFor(shown) === keyFor(row.file)}
            />
          );
        }
        const key = `${label}:${row.dir}`;
        const isOpen = forceOpen || !closed.has(key);
        const box = boxOf(row.files);
        return (
          <div className="rv-trow rv-tdirrow" key={`dir:${row.dir}`} style={{ paddingLeft: 22 }}>
            <Checkbox
              checked={box}
              label={`Stage folder ${row.dir}`}
              title={`${box === true ? "Unstage" : "Stage"} everything in ${row.dir}`}
              onChange={() =>
                stage(
                  row.files.map((file) => file.path),
                  box !== true,
                )
              }
            />
            <button
              type="button"
              className="rv-tpick rv-tdir"
              aria-expanded={isOpen}
              onClick={() => {
                const next = new Set(closed);
                if (next.has(key)) next.delete(key);
                else next.add(key);
                setClosed(next);
              }}
            >
              <span className="rv-chevw" data-closed={!isOpen}>
                <Icon name="chevron-down" size={11} weight={2.2} />
              </span>
              <Icon name="folder" weight={1.8} />
              <span className="rv-tn">{row.dir}</span>
            </button>
          </div>
        );
      })}
    </Section>
  );
}

function Stashes({ stashes }: { stashes: readonly Stash[] }) {
  const { run } = useReview();
  const [open, setOpen] = useState(true);
  const now = Math.floor(Date.now() / 1000);
  if (stashes.length === 0) return null;
  const act = (stash: Stash, what: Args["stashAct"]["act"], done: string) =>
    run(CALLS.stashAct, { index: stash.index, act: what } satisfies Args["stashAct"], done);
  return (
    <Section label="Stashes" count={stashes.length} open={open} onToggle={() => setOpen(!open)}>
      {stashes.map((stash) => (
        <div className="rv-trow rv-stashrow" key={stash.ref} title={stash.ref}>
          <span className="rv-stic">
            <Icon name="archive" size={12} />
          </span>
          <span className="rv-tn rv-grow">{stash.message}</span>
          <span className="rv-dim rv-sttime">{ago(stash.time, now)}</span>
          <span className="rv-stact">
            <button
              type="button"
              className="rv-btn rv-xs"
              title="Bring the files back and remove the stash"
              onClick={() => act(stash, "pop", `Popped "${stash.message}"`)}
            >
              Pop
            </button>
            <button
              type="button"
              className="rv-btn rv-xs rv-ghost"
              title="Bring the files back and keep the stash"
              onClick={() => act(stash, "apply", `Applied "${stash.message}"`)}
            >
              Apply
            </button>
            <button
              type="button"
              className="rv-ib rv-ib-s"
              aria-label="Drop stash"
              title="Drop this stash"
              onClick={() => act(stash, "drop", `Dropped ${stash.ref}`)}
            >
              <Icon name="trash" size={12} />
            </button>
          </span>
        </div>
      ))}
    </Section>
  );
}

function BranchButton({ snapshot }: { snapshot: Snapshot }) {
  const { call, run } = useReview();
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<readonly Branch[]>([]);
  const repository = snapshot.repository;
  useEffect(() => {
    if (!open) return;
    call<Branch[]>(CALLS.branches).then(setBranches, () => setOpen(false));
  }, [open, call]);
  if (repository === null) return null;
  const here = placeOfRepository(repository);
  const others = snapshot.repositories.filter((one) => !samePlace(one, here));
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      side="top"
      label="Switch branch"
      className="rv-menu rv-menu-tall"
      anchor={
        <button
          type="button"
          className="rv-branch"
          title="Switch branch"
          aria-haspopup="menu"
          onClick={() => setOpen(!open)}
        >
          <Icon name="branch" size={12} />
          <span className="rv-dim rv-brrepo">
            {repository.machineLabel === undefined ? "" : `${repository.machineLabel}: `}
            {repository.name} /
          </span>
          <b>{repository.branch ?? repository.head ?? "no commits"}</b>
          <Icon name="chevron-down" size={11} weight={2.2} />
        </button>
      }
    >
      <Menu
        label="Branches"
        items={[
          ...branches.slice(0, 40).map((branch) => ({
            id: `${branch.remote ? "r" : "l"}:${branch.name}`,
            label: branch.name,
            checked: branch.current,
            hint: branch.remote ? "remote" : undefined,
          })),
          ...(others.length > 0 ? [{ separator: true as const }] : []),
          ...others.map((one, at) => ({
            id: `repo:${at}`,
            label: `Repository ${splitPath(one.root).name}`,
            hint: one.label,
          })),
        ]}
        onSelect={(id) => {
          setOpen(false);
          if (id.startsWith("repo:")) {
            const one = others[Number(id.slice(5))];
            if (one) {
              run(CALLS.useRepository, {
                root: one.root,
                ...(one.machine === undefined ? {} : { machine: one.machine }),
              } satisfies Args["useRepository"]);
            }
            return;
          }
          const name = id.slice(2);
          if (branches.find((branch) => branch.name === name)?.current) return;
          run(
            CALLS.switchBranch,
            { name, remote: id.startsWith("r:") },
            `Switched to ${id.startsWith("r:") ? name.replace(/^[^/]+\//, "") : name}`,
          );
        }}
      />
    </Popover>
  );
}

/**
 * The box a commit is made from. Where a profile is chosen for commit messages, a
 * button has it write the message from what is staged: the text comes into the box as
 * it is written, and is the user's to change and to commit.
 */
function CommitBox({ snapshot, onPull }: { snapshot: Snapshot; onPull: () => void }) {
  const { run, call, say, draft, busy } = useReview();
  const [message, setMessage] = useState("");
  const [menu, setMenu] = useState<"push" | "commit" | null>(null);
  /** What is being written: what stays above it in the box, and what has come. */
  const [writing, setWriting] = useState<{ base: string; text: string } | null>(null);
  /** Whether the user is asked what to do with what they wrote themselves. */
  const [asking, setAsking] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const replace = useRef<HTMLButtonElement>(null);
  const under = useRef<Writing<Drafted> | null>(null);
  const writer = snapshot.jobs.commit;
  const repository = snapshot.repository;
  const staged = snapshot.files.filter((file) => file.staged).length;
  const tracked = snapshot.files.filter((file) => !file.untracked).length;
  const ahead = repository?.ahead ?? 0;
  const branch = repository?.branch ?? "";
  const upstream = repository?.upstream ?? (branch === "" ? "origin" : `origin/${branch}`);

  const toField = () => {
    setTimeout(() => {
      const box = field.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, 0);
  };

  const write = (mode: "fresh" | "replace" | "below") => {
    const before = message;
    const base = mode === "below" ? `${before.trimEnd()}\n\n` : "";
    setAsking(false);
    setWriting({ base, text: "" });
    const mine = draft<Drafted>(CALLS.draftCommit, (text) => {
      setWriting((now) => (now === null ? now : { ...now, text: now.text + text }));
    });
    under.current = mine;
    mine.done.then(
      (answer) => {
        under.current = null;
        setWriting(null);
        toField();
        if (answer.message === "") {
          if (!answer.stopped) say("The agent wrote nothing", true);
          return;
        }
        setMessage(base + answer.message);
        if (mode === "replace" && before.trim() !== "") {
          say("Message replaced", false, () => {
            setMessage(before);
            toField();
          });
        }
      },
      () => {
        under.current = null;
        setWriting(null);
      },
    );
  };
  const stop = () => under.current?.stop();
  const pressed = () => {
    if (writing !== null) {
      stop();
    } else if (staged === 0) {
      return;
    } else if (message.trim() !== "") {
      setAsking(true);
      setTimeout(() => replace.current?.focus(), 0);
    } else {
      write("fresh");
    }
  };
  const keep = () => {
    setAsking(false);
    toField();
  };
  // A draft nobody is there to read any more is stopped.
  useEffect(() => () => under.current?.stop(), []);
  // What is being written is followed to its end.
  const arrived = writing?.text.length ?? 0;
  useEffect(() => {
    if (arrived > 0 && field.current) field.current.scrollTop = field.current.scrollHeight;
  }, [arrived]);

  const commit = (how: { amend?: boolean; push?: boolean }) => {
    if (writing !== null) return;
    if (staged === 0 && !how.amend) {
      say("Stage at least one file first");
      return;
    }
    if (message.trim() === "" && !how.amend) {
      if (how.push) say("Write a commit message first");
      return;
    }
    call(CALLS.commit, { message, ...how } satisfies Args["commit"]).then(
      () => {
        setMessage("");
        say(
          how.amend
            ? "Amended the last commit"
            : `Committed ${count(staged, "file")}${branch === "" ? "" : ` to ${branch}`}${
                how.push ? `, and pushed to ${upstream}` : ""
              }`,
        );
      },
      () => undefined,
    );
  };
  const stash = (onlyStaged: boolean) =>
    call(CALLS.stash, {
      message: message.split("\n")[0] ?? "",
      staged: onlyStaged,
    } satisfies Args["stash"]).then(
      () => {
        setMessage("");
        say(`Stashed ${count(onlyStaged ? staged : snapshot.files.length, "file")} · stash@{0}`);
      },
      () => undefined,
    );

  const pushed = () => `Pushed ${count(ahead, "commit")} to ${upstream}`;
  const canCommit = staged > 0 && message.trim() !== "";
  return (
    <div className="rv-cbox">
      <div className="rv-crow">
        <BranchButton snapshot={snapshot} />
        <span className="rv-space" />
        {repository?.behind ? (
          <span className="rv-dim" title="Commits to pull">
            ↓{repository.behind}
          </span>
        ) : null}
        <span className="rv-split">
          <button
            type="button"
            className="rv-btn rv-sm"
            data-off={busy}
            title={`Push to ${upstream}`}
            onClick={() => run(CALLS.push, {}, pushed)}
          >
            {ahead > 0 ? `↑${ahead} ` : ""}Push
          </button>
          <Popover
            open={menu === "push"}
            onClose={() => setMenu(null)}
            align="end"
            label="Push options"
            className="rv-menu"
            anchor={
              <button
                type="button"
                className="rv-btn rv-sm rv-chev"
                data-on={menu === "push"}
                aria-haspopup="menu"
                aria-label="More push options"
                onClick={() => setMenu(menu === "push" ? null : "push")}
              >
                <Icon name="chevron-down" size={11} weight={2.2} />
              </button>
            }
          >
            <Menu
              label="Push options"
              items={[
                { id: "push", label: "Push", hint: ahead > 0 ? `↑${ahead}` : undefined },
                { id: "force", label: "Force push (with lease)" },
                { separator: true },
                { id: "pull", label: "Pull" },
                { id: "fetch", label: "Fetch" },
                ...(snapshot.jobs.pr && branch !== ""
                  ? [{ separator: true as const }, { id: "request", label: "Create pull request…" }]
                  : []),
              ]}
              onSelect={(id) => {
                setMenu(null);
                if (id === "push") run(CALLS.push, {}, pushed);
                else if (id === "force") {
                  run(CALLS.push, { force: true }, `Force-pushed ${branch} (with lease)`);
                } else if (id === "pull") run(CALLS.pull, null, `Pulled from ${upstream}`);
                else if (id === "request") onPull();
                else run(CALLS.fetch, null, "Fetched");
              }}
            />
          </Popover>
        </span>
      </div>
      <textarea
        ref={field}
        className={writing === null ? "rv-ta rv-mono" : "rv-ta rv-mono rv-wm-ing"}
        rows={3}
        placeholder="Commit message"
        aria-label="Commit message"
        spellCheck={false}
        readOnly={writing !== null}
        value={writing === null ? message : writing.base + writing.text}
        onChange={(event) => {
          if (writing === null) setMessage(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && writing !== null) {
            event.preventDefault();
            stop();
          } else if (event.key === "Escape" && asking) {
            event.preventDefault();
            setAsking(false);
          } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            commit({});
          }
        }}
      />
      {writer && (
        <div
          className="rv-wm-strip"
          data-on={asking}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            keep();
          }}
        >
          <div>
            <div className="rv-wm-ask rv-dim">
              <span className="rv-wm-q" title="Replace what you wrote?">
                Replace what you wrote?
              </span>
              <button
                ref={replace}
                type="button"
                className="rv-btn rv-xs rv-ghost"
                onClick={() => write("replace")}
              >
                Replace
              </button>
              <button type="button" className="rv-btn rv-xs rv-ghost" onClick={() => write("below")}>
                Add below
              </button>
              <button
                type="button"
                className="rv-wm-x"
                aria-label="Keep what I wrote"
                title="Keep what I wrote"
                onClick={keep}
              >
                <Icon name="x" size={10} weight={2.4} />
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="rv-crow">
        <span className="rv-dim">{staged > 0 ? `${staged} staged` : "Nothing staged"}</span>
        {writer && (
          <button
            type="button"
            className="rv-btn rv-sm rv-ghost rv-wm"
            data-run={writing !== null}
            disabled={staged === 0 && writing === null}
            title={
              writing !== null
                ? "Stop writing (Esc)"
                : staged === 0
                  ? "Stage a change first"
                  : `Write the message from the staged changes · ${writer.label}`
            }
            aria-label={writing !== null ? "Stop writing" : "Write message"}
            aria-busy={writing !== null}
            onClick={pressed}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || writing === null) return;
              event.preventDefault();
              stop();
            }}
          >
            <span className="rv-wm-ic">
              <span className="rv-wm-spark">
                <Icon name="wand" size={12} />
              </span>
              <span className="rv-wm-spin" aria-hidden="true" />
              <span className="rv-wm-stop" aria-hidden="true" />
            </span>
            <span className="rv-wm-lbl" aria-hidden="true">
              <span data-when="idle">Write message</span>
              <span data-when="run">Writing…</span>
              <span data-when="stop">Stop</span>
            </span>
          </button>
        )}
        <span className="rv-space" />
        <span className="rv-split">
          <button
            type="button"
            className={canCommit ? "rv-btn rv-sm rv-pri" : "rv-btn rv-sm"}
            data-off={!canCommit || busy || writing !== null}
            aria-disabled={!canCommit}
            onClick={() => commit({})}
          >
            Commit
          </button>
          <Popover
            open={menu === "commit"}
            onClose={() => setMenu(null)}
            align="end"
            side="top"
            label="Commit options"
            className="rv-menu"
            anchor={
              <button
                type="button"
                className={canCommit ? "rv-btn rv-sm rv-pri rv-chev" : "rv-btn rv-sm rv-chev"}
                data-on={menu === "commit"}
                data-off={writing !== null}
                aria-haspopup="menu"
                aria-label="More commit options"
                onClick={() => setMenu(menu === "commit" ? null : "commit")}
              >
                <Icon name="chevron-down" size={11} weight={2.2} />
              </button>
            }
          >
            <Menu
              label="Commit options"
              items={[
                {
                  id: "commit",
                  label: "Commit",
                  hint: staged > 0 ? `${staged} staged` : "Nothing staged",
                },
                { id: "commit-push", label: "Commit and push" },
                {
                  id: "amend",
                  label: "Amend last commit",
                  hint: repository?.head ?? undefined,
                  disabled: !repository?.head,
                },
                {
                  id: "undo",
                  label: "Undo last commit",
                  hint: repository?.head ?? undefined,
                  disabled: !repository?.head,
                },
                { separator: true },
                {
                  id: "stash",
                  label: "Stash all changes",
                  hint: String(snapshot.files.length),
                  disabled: snapshot.files.length === 0,
                },
                {
                  id: "stash-staged",
                  label: "Stash staged only",
                  hint: String(staged),
                  disabled: staged === 0,
                },
              ]}
              onSelect={(id) => {
                setMenu(null);
                if (id === "commit") commit({});
                else if (id === "commit-push") commit({ push: true });
                else if (id === "amend") commit({ amend: true });
                else if (id === "undo") {
                  run(CALLS.undoCommit, null, "Undid the last commit. Its files are staged again.");
                } else void stash(id === "stash-staged");
              }}
            />
          </Popover>
        </span>
      </div>
      {tracked === 0 && snapshot.files.length === 0 && repository?.operation ? (
        <span className="rv-dim">{repository.operation}</span>
      ) : null}
    </div>
  );
}

export function ChangesView() {
  const { snapshot, run } = useReview();
  const [tab, setTab] = useState<"changes" | "history">("changes");
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [tree, setTree] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [query, setQuery] = useState("");
  const [pulling, setPulling] = useState(false);
  const repository = snapshot.repository;

  // Filtered to a session's files, only those still to review are listed at first.
  const filtered = snapshot.filter;
  useEffect(() => {
    if (filtered !== null) {
      setOnlyOpen(true);
      setTab("changes");
    }
  }, [filtered]);
  useSessionKeys(snapshot);
  const source = sourceOf(snapshot, filtered);

  const visible = useMemo(
    () =>
      snapshot.files.filter(
        (file) =>
          matches(file.path, query) &&
          (filtered === null || (source?.files.includes(file.path) ?? false)) &&
          (!onlyOpen || (!file.untracked && toReview(stateOf(snapshot, file)))),
      ),
    [snapshot, query, onlyOpen, filtered, source],
  );
  const staged = visible.filter((file) => file.staged);
  const unstaged = visible.filter((file) => !file.staged);
  const left = snapshot.files.filter(
    (file) => !file.untracked && toReview(stateOf(snapshot, file)),
  ).length;
  const allStaged = visible.length > 0 && unstaged.length === 0;

  const stageAll = () => {
    if (visible.length === 0) return;
    const paths = (allStaged ? staged : unstaged).map((file) => file.path);
    run(
      allStaged ? CALLS.unstage : CALLS.stage,
      { paths } satisfies Args["paths"],
      `${allStaged ? "Unstaged" : "Staged"} ${count(paths.length, "file")}`,
    );
  };

  // Shift+S stages what is listed and Shift+U unstages it, when no field has the keyboard.
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.matches("input, textarea, [contenteditable]")) return;
      if (event.metaKey || event.ctrlKey || event.altKey || !event.shiftKey) return;
      const paths = (event.key === "S" ? unstaged : event.key === "U" ? staged : []).map(
        (file) => file.path,
      );
      if (paths.length === 0) return;
      event.preventDefault();
      run(
        event.key === "S" ? CALLS.stage : CALLS.unstage,
        { paths } satisfies Args["paths"],
        `${event.key === "S" ? "Staged" : "Unstaged"} ${count(paths.length, "file")}`,
      );
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, [staged, unstaged, run]);

  if (repository === null) return <NoRepository snapshot={snapshot} />;

  return (
    <main className="rv-pane">
      <BlockedLines snapshot={snapshot} />
      <div className="rv-tabs" role="tablist" aria-label="Changes or history">
        <button
          type="button"
          role="tab"
          className="rv-tab"
          aria-selected={tab === "changes"}
          onClick={() => setTab("changes")}
        >
          Changes <span className="rv-tabn">({snapshot.files.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          className="rv-tab"
          aria-selected={tab === "history"}
          onClick={() => setTab("history")}
        >
          History
        </button>
      </div>
      {tab === "changes" ? (
        <>
          <div className="rv-gtools">
            <button
              type="button"
              className="rv-tgl"
              aria-pressed={onlyOpen}
              title="Only files with changes still to review"
              onClick={() => setOnlyOpen(!onlyOpen)}
            >
              To review {left}
            </button>
            <span className="rv-seg" role="radiogroup" aria-label="How the files are listed">
              <button
                type="button"
                role="radio"
                aria-checked={tree}
                aria-label="Tree"
                title="Group by folder"
                onClick={() => setTree(true)}
              >
                <Icon name="tree" />
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={!tree}
                aria-label="List"
                title="Flat list"
                onClick={() => setTree(false)}
              >
                <Icon name="list" weight={2.2} />
              </button>
            </span>
            <button
              type="button"
              className="rv-ib"
              data-on={filtering || query !== ""}
              aria-label="Filter files"
              title="Filter files"
              onClick={() => {
                setFiltering(!filtering);
                if (filtering) setQuery("");
              }}
            >
              <Icon name="search" />
            </button>
            <button
              type="button"
              className="rv-ib"
              aria-label="Read the repository again"
              title="Read the repository again"
              onClick={() => run(CALLS.refresh)}
            >
              <Icon name="refresh" />
            </button>
            <span className="rv-space" />
            <button
              type="button"
              className="rv-stageall"
              data-off={visible.length === 0}
              title={
                allStaged
                  ? "Unstage everything in the list (Shift+U)"
                  : "Stage everything in the list (Shift+S)"
              }
              onClick={stageAll}
            >
              <Icon name={allStaged ? "minus" : "plus"} size={12} weight={allStaged ? 2.8 : 2.2} />
              <span className="rv-sal">{allStaged ? "Unstage All" : "Stage All"}</span>
            </button>
          </div>
          <SessionBar snapshot={snapshot} />
          <SessionQueue snapshot={snapshot} />
          {filtering && (
            <div className="rv-chtools">
              <label className="rv-filter">
                <Icon name="search" />
                <input
                  aria-label="Filter changed files"
                  placeholder="Filter files"
                  autoComplete="off"
                  spellCheck={false}
                  // The field was asked for: it is what the keyboard is for now.
                  autoFocus
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </label>
            </div>
          )}
          <div className="rv-tree">
            <ReviewedCard snapshot={snapshot} />
            {repository.operation !== null && (
              <div className="rv-dim rv-emptyrow">
                {repository.operation}: resolve the conflicts, then commit.
              </div>
            )}
            <FileSection
              label="Staged"
              files={staged}
              tree={tree}
              empty={null}
              snapshot={snapshot}
              forceOpen={query !== ""}
            />
            <FileSection
              label="Unstaged"
              files={unstaged}
              tree={tree}
              empty={
                staged.length > 0
                  ? null
                  : query !== ""
                    ? "No changed files match."
                    : onlyOpen
                      ? "Nothing left to review"
                      : "No changes"
              }
              snapshot={snapshot}
              forceOpen={query !== ""}
            />
            <Stashes stashes={snapshot.stashes} />
          </div>
        </>
      ) : (
        <History />
      )}
      <CommitBox snapshot={snapshot} onPull={() => setPulling(true)} />
      {pulling && <PullRequest snapshot={snapshot} onClose={() => setPulling(false)} />}
    </main>
  );
}
