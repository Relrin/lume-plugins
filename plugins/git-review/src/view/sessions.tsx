/**
 * The review by agent session: the bar that says which session's files are listed, the
 * card that says when they are all reviewed, the line that says which sessions wait,
 * the button over a diff that names the session that made it, and `[` and `]`, which
 * step from one session to the next.
 */

import { useEffect } from "react";

import { type Args, CALLS, type Snapshot, type Source } from "../shared.ts";
import { AgentAvatar } from "./avatar.tsx";
import { Icon } from "./icons.tsx";
import { count, openIn, sourceOf, stepSource, waiting } from "./model.ts";
import { useReview } from "./store.tsx";

/** Filters the files to a source's, or shows every file with null. */
function useFilter(): (key: string | null) => void {
  const { run } = useReview();
  return (key) => run(CALLS.setFilter, { key } satisfies Args["filter"]);
}

/** What a source is called: its title, and the agent's name before it where it has one. */
function named(source: Source): string {
  return source.sub === undefined ? source.title : `${source.title} (subagent)`;
}

/**
 * `]` goes to the next session with files still to review, `[` to the one before, when
 * no field has the keyboard.
 */
export function useSessionKeys(snapshot: Snapshot): void {
  const filter = useFilter();
  useEffect(() => {
    const pressed = (event: KeyboardEvent) => {
      if (event.key !== "[" && event.key !== "]") return;
      const target = event.target;
      if (target instanceof Element && target.matches("input, textarea, [contenteditable]")) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const next = stepSource(snapshot, event.key === "]" ? 1 : -1);
      if (next === null) return;
      event.preventDefault();
      filter(next.key);
    };
    window.addEventListener("keydown", pressed);
    return () => window.removeEventListener("keydown", pressed);
  }, [snapshot, filter]);
}

/** Over the list, while it is filtered to one session's files: which, and the way to the others. */
export function SessionBar({ snapshot }: { snapshot: Snapshot }) {
  const filter = useFilter();
  const { say } = useReview();
  if (snapshot.filter === null) return null;
  const source = sourceOf(snapshot, snapshot.filter);
  // Where this session is among all that changed files, reviewed or not.
  const list = snapshot.sources.filter((one) => one.key === snapshot.filter || one.files.length > 0);
  const at = list.findIndex((one) => one.key === snapshot.filter);
  const previous = stepSource(snapshot, -1);
  const next = stepSource(snapshot, 1);
  return (
    <div className="rv-sesbar">
      <span className="rv-dim">Session</span>
      <span className="rv-seschip" title={source === undefined ? undefined : `${source.label}: ${named(source)}`}>
        <span className="rv-seschip-t">{source === undefined ? "A session that is gone" : named(source)}</span>
        <button
          type="button"
          className="rv-seschip-x"
          aria-label="Show all sessions"
          title="Show all sessions"
          onClick={() => filter(null)}
        >
          <Icon name="x" size={10} weight={2.4} />
        </button>
      </span>
      <span className="rv-space" />
      <span className="rv-step">
        <button
          type="button"
          className="rv-ib rv-ib-s"
          aria-label="Previous session to review"
          title="Previous session to review  ["
          data-off={previous === null}
          onClick={() => (previous === null ? say("Nothing earlier to review") : filter(previous.key))}
        >
          <Icon name="chevron-left" size={13} weight={2.2} />
        </button>
        <span className="rv-step-pos">{at === -1 ? "" : `${at + 1}/${list.length}`}</span>
        <button
          type="button"
          className="rv-ib rv-ib-s"
          aria-label="Next session to review"
          title="Next session to review  ]"
          data-off={next === null}
          onClick={() => (next === null ? say("Every session is reviewed") : filter(next.key))}
        >
          <Icon name="chevron-right" size={13} weight={2.2} />
        </button>
      </span>
    </div>
  );
}

/** In place of the list, once the filtered session's files are all reviewed. */
export function ReviewedCard({ snapshot }: { snapshot: Snapshot }) {
  const filter = useFilter();
  const source = sourceOf(snapshot, snapshot.filter);
  if (source === undefined || openIn(snapshot, source) > 0) return null;
  const left = waiting(snapshot).filter((one) => one.key !== source.key);
  const next = left[0];
  return (
    <div className="rv-sesdone" role="status">
      <div className="rv-sesdone-t">
        <span className="rv-sesdone-ic">
          <Icon name="check" size={12} weight={2.6} />
        </span>
        {named(source)} is reviewed
      </div>
      <div className="rv-sesdone-s">
        {next === undefined
          ? "That was the last one. Nothing else is waiting for review."
          : `${count(left.length, "more session")} to review. Up next: ${named(next)}, ${count(openIn(snapshot, next), "file")}.`}
      </div>
      <div className="rv-crow">
        {next !== undefined && (
          <button type="button" className="rv-btn rv-sm rv-pri" onClick={() => filter(next.key)}>
            Review next<kbd className="rv-kbd">]</kbd>
          </button>
        )}
        <button type="button" className="rv-btn rv-sm" onClick={() => filter(null)}>
          All sessions
        </button>
      </div>
    </div>
  );
}

/**
 * Under the files: the sessions whose files wait for review. While the list is filtered
 * to a session still being reviewed, those that wait after it.
 */
export function SessionQueue({ snapshot }: { snapshot: Snapshot }) {
  const filter = useFilter();
  const current = sourceOf(snapshot, snapshot.filter);
  // A session all reviewed has its card, which says what comes next.
  if (current !== undefined && openIn(snapshot, current) === 0) return null;
  const list = waiting(snapshot).filter((one) => one.key !== snapshot.filter);
  const next = list[0];
  if (next === undefined) return null;
  const more = snapshot.filter === null ? "" : " more";
  return (
    <button
      type="button"
      className="rv-queue"
      title="Jump to the next session to review  ]"
      onClick={() => filter(next.key)}
    >
      <span className="rv-qdot" />
      <span className="rv-qtxt">
        <span>{list.length === 1 ? `1${more} session waiting` : `${list.length}${more} sessions waiting`}</span>
        <span className="rv-dim">Next: {named(next)}</span>
      </span>
      <kbd className="rv-kbd">]</kbd>
    </button>
  );
}

/** Over a file's diff: the session that changed it, which filters the list to that session. */
export function SourceButton({ snapshot, path }: { snapshot: Snapshot; path: string }) {
  const filter = useFilter();
  const source = snapshot.sources.find((one) => one.files.includes(path));
  if (source === undefined) return null;
  return (
    <button
      type="button"
      className="rv-src"
      title="Source of this change: show everything from this session"
      aria-pressed={snapshot.filter === source.key}
      onClick={() => filter(snapshot.filter === source.key ? null : source.key)}
    >
      <span className="rv-src-from">from</span>
      <AgentAvatar agent={source.agent} label={source.label} small />
      <span className="rv-src-agent">{source.label}</span>
      <span className="rv-src-title">{named(source)}</span>
    </button>
  );
}
