/**
 * The sheet a pull request is written on. The branch is pushed, the profile chosen for
 * pull requests writes a title and a description from its commits, and both are the
 * user's to change, to copy, and to take to the page on GitHub where the pull request
 * is made. Nothing is made here: the page is opened with the text filled in.
 */

import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";

import { splitAnswer } from "../host/prompts.ts";
import { type Args, CALLS, type Opened, type PullDraft, type Snapshot } from "../shared.ts";
import { Icon } from "./icons.tsx";
import { useReview, type Writing } from "./store.tsx";

/** What in the sheet takes the keyboard, in the order Tab goes. */
const FOCUSABLE = "button:not(:disabled), input, textarea";

export function PullRequest({ snapshot, onClose }: { snapshot: Snapshot; onClose: () => void }) {
  const { call, say, draft } = useReview();
  /** What the agent has said so far, while it writes. */
  const [raw, setRaw] = useState<string | null>("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [ends, setEnds] = useState<Pick<PullDraft, "base" | "branch" | "canOpen"> | null>(null);
  /** What was left on the clipboard because the page's address could not carry it. */
  const [left, setLeft] = useState<string | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const under = useRef<Writing<PullDraft> | null>(null);
  const started = useRef(false);

  const repository = snapshot.repository;
  const writer = snapshot.jobs.pr;
  const writing = raw !== null;
  const pushes = repository !== null && (repository.upstream === null || repository.ahead > 0);

  const write = useCallback(() => {
    setRaw("");
    setLeft(null);
    const mine = draft<PullDraft>(CALLS.draftPull, (text) => {
      setRaw((now) => (now === null ? now : now + text));
    });
    under.current = mine;
    mine.done.then(
      (answer) => {
        if (under.current !== mine) return;
        under.current = null;
        setRaw(null);
        setTitle(answer.title);
        setBody(answer.body);
        setEnds({ base: answer.base, branch: answer.branch, canOpen: answer.canOpen });
      },
      () => {
        if (under.current !== mine) return;
        under.current = null;
        setRaw(null);
      },
    );
  }, [draft]);

  useEffect(() => {
    // Once, however often the sheet is drawn.
    if (!started.current) {
      started.current = true;
      write();
    }
    sheet.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
  }, [write]);
  // A draft nobody is there to read any more is stopped.
  useEffect(() => () => under.current?.stop(), []);

  const close = () => {
    under.current?.stop();
    onClose();
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (writing) under.current?.stop();
      else close();
      return;
    }
    if (event.key !== "Tab") return;
    // The keyboard stays in the sheet while it is open.
    const all = [...(sheet.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const first = all[0];
    const last = all[all.length - 1];
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const copy = (text: string, said: string) => {
    call(CALLS.copy, { text } satisfies Args["copy"]).then(
      () => say(said),
      () => undefined,
    );
  };

  const open = () => {
    call<Opened>(CALLS.openPull, { title, body } satisfies Args["openPull"]).then(
      (opened) => {
        setLeft(
          opened.carried === "all"
            ? null
            : opened.carried === "title"
              ? "The description is on the clipboard: the page's address is too short to carry it. Paste it there."
              : "The title and the description are on the clipboard: the page's address is too short to carry them. Paste them there.",
        );
        say("Opened the page on GitHub");
      },
      () => undefined,
    );
  };

  const shown = writing ? splitAnswer(raw) : { title, body };

  return (
    <div
      ref={sheet}
      className="rv-sheet"
      role="dialog"
      aria-modal="true"
      aria-label="Pull request"
      onKeyDown={keys}
    >
      <div className="rv-sheet-head">
        <span className="rv-sheet-t">Pull request</span>
        <span className="rv-dim rv-grow">
          {ends
            ? `${ends.branch} → ${ends.base}`
            : (repository?.branch ?? "")}
        </span>
        <button
          type="button"
          className="rv-ib"
          aria-label="Close"
          title="Close (Esc)"
          onClick={close}
        >
          <Icon name="x" />
        </button>
      </div>
      <div className="rv-sheet-body">
        <label className="rv-sheet-l" htmlFor="rv-pull-title">
          Title
        </label>
        <input
          id="rv-pull-title"
          className="rv-ta rv-sheet-in"
          autoComplete="off"
          spellCheck={false}
          placeholder={writing ? "" : "What the branch does"}
          readOnly={writing}
          data-writing={writing}
          value={shown.title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <label className="rv-sheet-l" htmlFor="rv-pull-body">
          Description
        </label>
        <textarea
          id="rv-pull-body"
          className="rv-ta rv-sheet-ta"
          spellCheck={false}
          placeholder={writing ? "" : "What changes and why, in Markdown"}
          readOnly={writing}
          data-writing={writing}
          value={shown.body}
          onChange={(event) => setBody(event.target.value)}
        />
        {left !== null && <p className="rv-sheet-note">{left}</p>}
      </div>
      <div className="rv-sheet-foot">
        {writing ? (
          <>
            <span className="rv-wm-spin rv-sheet-spin" aria-hidden="true" />
            <span className="rv-dim rv-grow" role="status">
              {pushes ? "Pushing, then writing" : "Writing"}
              {writer ? ` with ${writer.label}` : ""}…
            </span>
            <button type="button" className="rv-btn rv-sm" onClick={() => under.current?.stop()}>
              Stop
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="rv-btn rv-sm rv-ghost"
              title={writer ? `Write it again · ${writer.label}` : "Write it again"}
              onClick={write}
            >
              <Icon name="wand" size={12} />
              Write again
            </button>
            <span className="rv-space" />
            <button
              type="button"
              className="rv-btn rv-sm"
              data-off={title.trim() === ""}
              onClick={() => copy(title, "Title copied")}
            >
              Copy title
            </button>
            <button
              type="button"
              className="rv-btn rv-sm"
              data-off={body.trim() === ""}
              onClick={() => copy(body, "Description copied")}
            >
              Copy description
            </button>
            {ends?.canOpen && (
              <button
                type="button"
                className="rv-btn rv-sm rv-pri"
                title={`Compare ${ends.branch} with ${ends.base} on GitHub and make the pull request there`}
                onClick={open}
              >
                Open on GitHub
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
