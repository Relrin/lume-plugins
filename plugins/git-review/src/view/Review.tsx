/**
 * The review: the changes of the file that is chosen, in a pane. Over the diff, the
 * file and how it is shown; under it, how far the review has got and the way to send
 * it. The file is chosen in the Changes panel or with the arrows here.
 */

import { Menu, Popover, Segmented, Switch, useView } from "@lume/plugin-kit";
import { useEffect, useMemo, useRef, useState } from "react";

import {
  type Args,
  CALLS,
  type Display,
  type FileDiff,
  type FileEntry,
  type FileSides,
  type Recipient,
  type SendAnswer,
  type Shown,
} from "../shared.ts";
import { labelOf } from "../host/recipients.ts";
import { FileHunks } from "./Diff.tsx";
import { Icon } from "./icons.tsx";
import { count, keyFor, progress, sourceOf, splitPath, stateOf } from "./model.ts";
import { NoRepository } from "./Problem.tsx";
import { useRecipients } from "./recipients.tsx";
import { StatusLetter } from "./StatusLetter.tsx";
import { AskReviewer } from "./reviewers.tsx";
import { SourceButton, useSessionKeys } from "./sessions.tsx";
import { useReview } from "./store.tsx";

/** The small tile that says what kind of file it is, for the kinds that have one. */
function FileTile({ path }: { path: string }) {
  const ending = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? "";
  const label = ending.slice(0, 3).toUpperCase();
  if (label === "") return null;
  return (
    <span className="rv-fi" data-kind={ending}>
      {ending === "md" ? "M↓" : label}
    </span>
  );
}

function DisplayOptions({ display }: { display: Display }) {
  const { run } = useReview();
  const [open, setOpen] = useState(false);
  const set = (change: Partial<Display>) =>
    run(CALLS.setDisplay, { display: { ...display, ...change } });
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="end"
      label="Diff display"
      className="rv-pop"
      anchor={
        <button
          type="button"
          className="rv-ib"
          data-on={open}
          aria-label="Display options"
          title="Display options"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="display" size={14} weight={1.8} />
        </button>
      }
    >
      <span className="rv-pl">Layout</span>
      <Segmented
        full
        label="Layout"
        value={display.layout}
        onChange={(layout) => set({ layout })}
        options={[
          { value: "stacked", label: "Stacked" },
          { value: "split", label: "Split" },
        ]}
      />
      <span className="rv-pl">Change markers</span>
      <Segmented
        full
        label="Change markers"
        value={display.markers}
        onChange={(markers) => set({ markers })}
        options={[
          { value: "bars", label: "Bars" },
          { value: "classic", label: "+ / −" },
          { value: "none", label: "None" },
        ]}
      />
      <span className="rv-pl">Inline changes</span>
      <Segmented
        full
        label="Inline changes"
        value={display.inline}
        onChange={(inline) => set({ inline })}
        options={[
          { value: "word", label: "Word" },
          { value: "char", label: "Character" },
          { value: "none", label: "Off" },
        ]}
      />
      <span className="rv-hr" />
      <label className="rv-swrow">
        Line backgrounds
        <Switch
          checked={display.backgrounds}
          onChange={(backgrounds) => set({ backgrounds })}
          label="Line backgrounds"
        />
      </label>
      <label className="rv-swrow">
        Wrap long lines
        <Switch checked={display.wrap} onChange={(wrap) => set({ wrap })} label="Wrap long lines" />
      </label>
    </Popover>
  );
}

/** The bar over the diff: what is left to decide in this file, and deciding it all at once. */
function DecideBar({ file, hunks }: { file: FileEntry; hunks: readonly string[] }) {
  const { snapshot, run } = useReview();
  const state = stateOf(snapshot, file);
  const mark = (mark: "accepted" | "rejected" | null) =>
    run(CALLS.mark, {
      path: file.path,
      staged: file.staged,
      keys: hunks,
      mark,
    } satisfies Args["mark"]);
  return (
    <div className="rv-fh2">
      <span className="rv-dim rv-grow">
        {state === "open" && hunks.length > 0 ? `${count(hunks.length, "change")} to review` : ""}
      </span>
      {state === "open" || state === "partial" ? (
        <>
          <button type="button" className="rv-btn" onClick={() => mark("rejected")}>
            Reject all
          </button>
          <button type="button" className="rv-btn rv-btn-acc" onClick={() => mark("accepted")}>
            <Icon name="check" size={12} weight={2.6} /> Accept all
          </button>
        </>
      ) : (
        <>
          <span
            className="rv-done"
            data-tone={state === "accepted" ? "accept" : state === "rejected" ? "reject" : "mixed"}
          >
            {state === "accepted" && <Icon name="check" size={12} weight={2.6} />}
            {state === "accepted"
              ? "Accepted"
              : state === "rejected"
                ? "Rejected"
                : "Partly accepted"}
          </span>
          <button type="button" className="rv-link" onClick={() => mark(null)}>
            Undo
          </button>
        </>
      )}
    </div>
  );
}

/** How a review that was sent went, in a line. */
function sentWords(sent: SendAnswer): string {
  const parts = sent.sent.map((one) =>
    one.notes === 0
      ? `the rejected changes to ${one.label}`
      : `${count(one.notes, "note")} to ${one.label}`,
  );
  let line = parts.length === 0 ? "Sent" : `Sent ${parts.join(", ")}`;
  if (sent.reverted > 0) line += ` · reverted ${count(sent.reverted, "rejected change")}`;
  const kept = sent.unsent.reduce((sum, one) => sum + one.notes, 0);
  if (sent.unsent.length > 0) {
    const [first] = sent.unsent;
    line += ` · ${kept > 0 ? count(kept, "note") : "the rest"} not sent (${first?.why ?? "not sent"})`;
  }
  if (sent.moved > 0) {
    line += ` · ${count(sent.moved, "note")} went to the usual recipient, as ${
      sent.moved === 1 ? "its own session is" : "their own sessions are"
    } closed`;
  }
  return line;
}

function Footer() {
  const { snapshot, run, busy } = useReview();
  const { reach, options, usual } = useRecipients();
  const [open, setOpen] = useState(false);
  const made = progress(snapshot);
  const sending = made.pending + made.rejected;
  const anyone = snapshot.canSend && options.length > 0;
  const send = (to?: Recipient) =>
    run(CALLS.send, (to === undefined ? {} : { to }) satisfies Args["send"], (answer) =>
      sentWords(answer as SendAnswer),
    );
  const apply = () =>
    run(CALLS.apply, null, (answer) => {
      const reverted = (answer as { reverted: number }).reverted;
      return reverted === 0 ? null : `Reverted ${count(reverted, "rejected change")}`;
    });
  return (
    <footer className="rv-foot">
      <span className="rv-dim">
        {made.reviewed} of {made.total} reviewed
        {made.rejected > 0 && ` · ${made.rejected} rejected`}
        {made.pending > 0 && ` · ${count(made.pending, "note")}`}
      </span>
      <span className="rv-space" />
      <span className="rv-hint">Hover a line, press + to leave a note</span>
      {!anyone && (
        <button
          type="button"
          className={made.rejected > 0 ? "rv-btn rv-pri" : "rv-btn"}
          data-off={made.rejected === 0 || busy}
          title={
            snapshot.canSend
              ? "No agent session is open. Revert the rejected changes in the working tree"
              : "Revert the rejected changes in the working tree"
          }
          onClick={apply}
        >
          Apply{made.rejected > 0 && <span className="rv-cnt">{made.rejected}</span>}
        </button>
      )}
      {anyone && (
        <span className="rv-split">
          <button
            type="button"
            className="rv-btn rv-pri"
            data-off={sending === 0 || busy}
            title={
              usual === null
                ? "Send each note to whom it is for"
                : `Send each note to whom it is for; the rest and the rejected changes go to ${labelOf(usual, reach)}`
            }
            onClick={() => send()}
          >
            <Icon name="send" size={12} /> Send review
            {sending > 0 && <span className="rv-cnt">{sending}</span>}
          </button>
          <Popover
            open={open}
            onClose={() => setOpen(false)}
            align="end"
            side="top"
            label="Who gets the review"
            className="rv-menu"
            anchor={
              <button
                type="button"
                className="rv-btn rv-pri rv-chev"
                data-on={open}
                aria-label="Choose who gets the review"
                title="Choose who gets the review"
                aria-haspopup="menu"
                onClick={() => setOpen(!open)}
              >
                <Icon name="chevron-down" size={12} weight={2.2} />
              </button>
            }
          >
            <Menu
              label="Who gets the review"
              items={[
                ...options.map((option) => ({
                  id: option.key,
                  label: `Send all to ${option.fresh ? `a new ${option.name} reviewer` : option.label}`,
                  hint: option.fresh ? undefined : option.sub.split(" · ").pop(),
                  disabled: sending === 0,
                })),
                { separator: true as const },
                {
                  id: "apply",
                  label: "Revert rejected without sending",
                  hint: made.rejected > 0 ? String(made.rejected) : undefined,
                  disabled: made.rejected === 0,
                },
              ]}
              onSelect={(id) => {
                setOpen(false);
                if (id === "apply") {
                  apply();
                  return;
                }
                const option = options.find((one) => one.key === id);
                if (option) send(option.to);
              }}
            />
          </Popover>
        </span>
      )}
    </footer>
  );
}

/** Loads the diff the view shows, again whenever the file or the tree changes. */
function useDiff(shown: Shown, tree: number): { diff: FileDiff | null; failed: string | null } {
  const view = useView();
  const [held, setHeld] = useState<{ key: string; diff: FileDiff | null; failed: string | null }>({
    key: "",
    diff: null,
    failed: null,
  });
  const key =
    shown.kind === "file"
      ? `f:${shown.staged}:${shown.path}`
      : shown.kind === "commit"
        ? `c:${shown.hash}:${shown.path ?? ""}`
        : "";
  useEffect(() => {
    if (shown.kind === "none" || (shown.kind === "commit" && shown.path === undefined))
      return undefined;
    let current = true;
    const args: Args["diff"] =
      shown.kind === "file"
        ? { path: shown.path, staged: shown.staged }
        : { commit: shown.hash, path: shown.path ?? "" };
    view.host.call<FileDiff>(CALLS.diff, args).then(
      (diff) => {
        if (current) setHeld({ key, diff, failed: null });
      },
      (error: unknown) => {
        if (current) {
          setHeld((before) => ({
            key,
            // A file that changed under the view keeps showing what it had until it is read.
            diff: before.key === key ? before.diff : null,
            failed: error instanceof Error ? error.message : String(error),
          }));
        }
      },
    );
    return () => {
      current = false;
    };
    // The tree's revision is what says the file may have changed.
  }, [view, key, tree]);
  return held.key === key ? held : { diff: null, failed: null };
}

export function ReviewView() {
  const { snapshot, run } = useReview();
  const view = useView();
  const { shown, repository } = snapshot;
  useSessionKeys(snapshot);
  // Filtered to a session's files, the arrows go through those alone.
  const source = sourceOf(snapshot, snapshot.filter);
  const files = useMemo(
    () =>
      snapshot.files
        .filter((file) => source === undefined || source.files.includes(file.path))
        .sort((a, b) => Number(b.staged) - Number(a.staged) || a.path.localeCompare(b.path)),
    [snapshot.files, source],
  );
  const at = shown.kind === "file" ? files.findIndex((file) => keyFor(file) === keyFor(shown)) : -1;
  const file = at === -1 ? null : (files[at] ?? null);

  // Nothing chosen yet: the first file that still has something to look at.
  const chose = useRef(false);
  useEffect(() => {
    if (shown.kind !== "none" || files.length === 0) return;
    if (chose.current && snapshot.files.length === 0) return;
    chose.current = true;
    const first = files.find((one) => !one.untracked) ?? files[0];
    if (first) {
      run(CALLS.show, { shown: { kind: "file", path: first.path, staged: first.staged } });
    }
  }, [shown.kind, files, run, snapshot.files.length]);

  const { diff, failed } = useDiff(shown, snapshot.tree);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.scrollTo({ top: 0 });
  }, [
    shown.kind === "file" ? keyFor(shown) : shown.kind === "commit" ? shown.hash + shown.path : "",
  ]);

  const go = (by: number) => {
    if (files.length === 0) return;
    const next = files[(Math.max(at, 0) + by + files.length) % files.length];
    if (next) run(CALLS.show, { shown: { kind: "file", path: next.path, staged: next.staged } });
  };

  if (repository === null) return <NoRepository snapshot={snapshot} />;

  if (shown.kind === "commit") {
    const path = shown.path ?? "";
    const { dir, name } = splitPath(path);
    return (
      <main className="rv-pane">
        <header className="rv-ph">
          <FileTile path={path} />
          <span className="rv-path">
            <span className="rv-path-dir">{dir === "" ? "" : `${dir}/`}</span>
            <span className="rv-path-base">{name}</span>
          </span>
          <span className="rv-dim">in commit {shown.hash.slice(0, 8)}</span>
          <span className="rv-space" />
          <DisplayOptions display={snapshot.display} />
          <button
            type="button"
            className="rv-btn rv-sm"
            onClick={() => run(CALLS.show, { shown: { kind: "none" } })}
          >
            Back to changes
          </button>
        </header>
        <div className="rv-body" ref={body}>
          {diff !== null ? (
            <FileHunks
              diff={diff}
              entry={null}
              sides={() =>
                view.host.call<FileSides>(CALLS.contents, {
                  commit: shown.hash,
                  path,
                  staged: false,
                })
              }
            />
          ) : (
            <div className="rv-plain">{failed ?? ""}</div>
          )}
        </div>
      </main>
    );
  }

  if (file === null) {
    return (
      <main className="rv-pane">
        <div className="rv-allclear">
          {files.length === 0 ? "Everything is committed." : "Choose a file in the Changes panel."}
        </div>
        <Footer />
      </main>
    );
  }

  const { dir, name } = splitPath(file.path);
  return (
    <main className="rv-pane">
      <header className="rv-ph">
        <FileTile path={file.path} />
        <span className="rv-path" title={file.from ? `${file.from} → ${file.path}` : file.path}>
          <span className="rv-path-dir">{dir === "" ? "" : `${dir}/`}</span>
          <span className="rv-path-base">{name}</span>
        </span>
        <span className="rv-plus">+{file.added}</span>
        <span className="rv-minus">−{file.removed}</span>
        <StatusLetter file={file} />
        <span className="rv-dim">{file.staged ? "staged" : ""}</span>
        <SourceButton snapshot={snapshot} path={file.path} />
        <span className="rv-space" />
        <span className="rv-nav">
          <button
            type="button"
            className="rv-ib"
            aria-label="Previous file"
            title="Previous file"
            onClick={() => go(-1)}
          >
            <Icon name="chevron-up" weight={2.2} />
          </button>
          <span className="rv-pos">
            {at + 1}/{files.length}
          </span>
          <button
            type="button"
            className="rv-ib"
            aria-label="Next file"
            title="Next file"
            onClick={() => go(1)}
          >
            <Icon name="chevron-down" weight={2.2} />
          </button>
        </span>
        <AskReviewer snapshot={snapshot} path={file.path} />
        <DisplayOptions display={snapshot.display} />
      </header>
      {diff !== null && !file.untracked && (
        <DecideBar file={file} hunks={diff.hunks.map((hunk) => hunk.key)} />
      )}
      <div className="rv-body" ref={body}>
        {diff !== null ? (
          <FileHunks
            diff={diff}
            entry={{ path: file.path, staged: file.staged }}
            sides={() =>
              view.host.call<FileSides>(CALLS.contents, {
                path: file.path,
                staged: file.staged,
              } satisfies Args["contents"])
            }
          />
        ) : (
          <div className="rv-plain">{failed ?? ""}</div>
        )}
      </div>
      <Footer />
    </main>
  );
}
