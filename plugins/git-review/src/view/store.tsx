/**
 * What every part of a view shares: the snapshot the plugin's code keeps, the way to
 * ask the code to do something, and the one message at the bottom of the view that
 * says how it went.
 */

import { HostError, useHostEvent, useView } from "@lume/plugin-kit";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  type Args,
  CALLS,
  type DraftPiece,
  EVENTS,
  FAILURES,
  type GitFailure,
  type Outcome,
  SLOW,
  type Snapshot,
} from "../shared.ts";
import { Icon } from "./icons.tsx";

/** How long a message stays: one that says what was done, one with a way back, a failure. */
const TOAST_MS = 2600;
const UNDO_MS = 5000;
const PROBLEM_MS = 6000;

/** Something an agent is writing for this view. */
export interface Writing<T> {
  /** How it ended. A failure is said in the view, and thrown. */
  readonly done: Promise<T>;
  /** Stops it; `done` then gives what had come. */
  stop(): void;
}

export interface Review {
  readonly snapshot: Snapshot;
  /** Asks the plugin's code for something. A failure is said in the view, and thrown. */
  call<T = unknown>(name: string, args?: unknown): Promise<T>;
  /** The same, for when nothing more is done with the answer or the failure. */
  run(name: string, args?: unknown, done?: string | ((answer: unknown) => string | null)): void;
  /** With `undo`, the message offers to take back what it tells of. */
  say(message: string, problem?: boolean, undo?: () => void): void;
  /** Has an agent write something, telling `onText` each piece as it comes. */
  draft<T>(name: string, onText: (text: string) => void): Writing<T>;
  /** Whether something asked for is still under way. */
  readonly busy: boolean;
}

const ReviewContext = createContext<Review | null>(null);

export function useReview(): Review {
  const review = useContext(ReviewContext);
  if (review === null) throw new Error("useReview is used inside a ReviewProvider");
  return review;
}

/** What a failure says to the user. */
export function words(error: unknown): string {
  if (error instanceof HostError) {
    if (error.code === FAILURES.patchRejected) {
      return "The file changed since this was read, so that could not be applied. Try again.";
    }
    const data = error.data as Partial<GitFailure> | null;
    if (error.code === FAILURES.failed && data?.stderr) {
      const line = data.stderr
        .split("\n")
        .map((one) => one.trim())
        .filter((one) => one !== "" && !one.startsWith("hint:"))
        .slice(0, 2)
        .join(" ");
      if (line !== "") return line.replace(/^(fatal|error): /, "");
    }
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

function isSnapshot(value: unknown): value is Snapshot {
  return typeof value === "object" && value !== null && "revision" in value && "files" in value;
}

export function ReviewProvider({ children }: { children: ReactNode }) {
  const view = useView();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [toast, setToast] = useState<{
    text: string;
    problem: boolean;
    undo?: () => void;
    id: number;
  } | null>(null);
  const [pending, setPending] = useState(0);
  const next = useRef(1);

  const take = useCallback((now: Snapshot) => {
    setSnapshot((before) => (before === null || now.revision >= before.revision ? now : before));
  }, []);
  useHostEvent<Snapshot>(EVENTS.snapshot, take);
  useEffect(() => {
    view.host.call<Snapshot>(CALLS.snapshot).then(take, () => undefined);
  }, [view, take]);

  // The calls that take their time answer with an event: who waits for which.
  const slow = useRef(
    new Map<string, { resolve: (answer: unknown) => void; reject: (error: unknown) => void }>(),
  );
  useHostEvent<Outcome>(EVENTS.outcome, (outcome) => {
    const waiting = slow.current.get(outcome.ticket);
    if (!waiting) return;
    slow.current.delete(outcome.ticket);
    if (outcome.ok) waiting.resolve(outcome.answer);
    else waiting.reject(new HostError(outcome.code, outcome.message, outcome.data));
  });

  // What an agent writes comes piece by piece: who is told the pieces of which.
  const pieces = useRef(new Map<string, (text: string) => void>());
  useHostEvent<DraftPiece>(EVENTS.draft, (piece) => {
    pieces.current.get(piece.ticket)?.(piece.text);
  });

  const say = useCallback((text: string, problem = false, undo?: () => void) => {
    setToast({ text, problem, ...(undo ? { undo } : {}), id: next.current++ });
  }, []);
  useEffect(() => {
    if (toast === null) return undefined;
    const timer = setTimeout(
      () => setToast(null),
      toast.problem ? PROBLEM_MS : toast.undo ? UNDO_MS : TOAST_MS,
    );
    return () => clearTimeout(timer);
  }, [toast]);

  const call = useCallback(
    async <T,>(name: string, args?: unknown): Promise<T> => {
      setPending((count) => count + 1);
      try {
        let answer: T;
        if (SLOW.includes(name)) {
          const ticket = `t${next.current++}`;
          const over = new Promise<unknown>((resolve, reject) => {
            slow.current.set(ticket, { resolve, reject });
          });
          try {
            await view.host.call(name, { ...((args as object | null) ?? {}), ticket });
          } catch (error) {
            slow.current.delete(ticket);
            throw error;
          }
          answer = (await over) as T;
        } else {
          answer = await view.host.call<T>(name, args ?? null);
        }
        // What changes the repository answers with what there is now.
        if (isSnapshot(answer)) take(answer);
        return answer;
      } catch (error) {
        // Having said no is no failure to report.
        if (!(error instanceof HostError && error.code === FAILURES.declined)) {
          say(words(error), true);
        }
        throw error;
      } finally {
        setPending((count) => count - 1);
      }
    },
    [view, take, say],
  );

  const run = useCallback<Review["run"]>(
    (name, args, done) => {
      call(name, args).then(
        (answer) => {
          const text = typeof done === "function" ? done(answer) : done;
          if (text) say(text);
        },
        () => undefined,
      );
    },
    [call, say],
  );

  const draft = useCallback(
    <T,>(name: string, onText: (text: string) => void): Writing<T> => {
      const ticket = `t${next.current++}`;
      pieces.current.set(ticket, onText);
      const over = new Promise<unknown>((resolve, reject) => {
        slow.current.set(ticket, { resolve, reject });
      });
      const done = view.host
        .call(name, { ticket })
        .then(() => over)
        .catch((error: unknown) => {
          slow.current.delete(ticket);
          say(words(error), true);
          throw error;
        })
        .finally(() => pieces.current.delete(ticket)) as Promise<T>;
      return {
        done,
        stop: () => {
          view.host
            .call(CALLS.cancelDraft, { ticket } satisfies Args["cancelDraft"])
            .catch(() => undefined);
        },
      };
    },
    [view, say],
  );

  const review = useMemo<Review | null>(
    () => (snapshot === null ? null : { snapshot, call, run, say, draft, busy: pending > 0 }),
    [snapshot, call, run, say, draft, pending],
  );

  if (review === null) return <div className="rv-wait" role="status" />;
  return (
    <ReviewContext.Provider value={review}>
      {children}
      {toast !== null && (
        <div key={toast.id} className="rv-toast" data-problem={toast.problem} role="status">
          {toast.problem && (
            <span className="rv-toastbad">
              <Icon name="alert" size={14} />
            </span>
          )}
          <span className="rv-toastt" title={toast.text}>
            {toast.text}
          </span>
          {toast.undo && (
            <button
              type="button"
              className="rv-toastu"
              onClick={() => {
                toast.undo?.();
                setToast(null);
              }}
            >
              Undo
            </button>
          )}
        </div>
      )}
    </ReviewContext.Provider>
  );
}
