/**
 * A line that says what was just done, at the foot of the page, and for a while offers
 * to take it back.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { cx } from "../common.tsx";

/** How long a line stays, and how long one that can be taken back does. */
const SHOWN_MS = 2600;
const UNDO_MS = 6000;
/** How long a line takes to leave. */
const LEAVING_MS = 150;

export interface Toast {
  readonly text: string;
  readonly undo?: (() => void) | undefined;
}

export interface Toasts {
  readonly shown: (Toast & { readonly leaving: boolean }) | null;
  say(text: string, undo?: () => void): void;
  dismiss(): void;
}

/** One line at a time: a new one takes the place of the one before it. */
export function useToasts(): Toasts {
  const [shown, setShown] = useState<(Toast & { leaving: boolean }) | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const clear = () => {
    for (const timer of timers.current) clearTimeout(timer);
    timers.current = [];
  };
  useEffect(() => clear, []);

  const dismiss = useCallback(() => {
    clear();
    setShown((now) => (now ? { ...now, leaving: true } : now));
    timers.current.push(setTimeout(() => setShown(null), LEAVING_MS));
  }, []);

  const say = useCallback(
    (text: string, undo?: () => void) => {
      clear();
      setShown({ text, undo, leaving: false });
      timers.current.push(setTimeout(dismiss, undo ? UNDO_MS : SHOWN_MS));
    },
    [dismiss],
  );

  return { shown, say, dismiss };
}

export function ToastLine({ toasts }: { toasts: Toasts }) {
  const { shown } = toasts;
  if (shown === null) return null;
  return (
    <div className={cx("cs-toast", shown.leaving && "out")} role="status">
      {shown.text}
      {shown.undo ? (
        <button
          type="button"
          className="ca-btn ghost sm"
          onClick={() => {
            shown.undo?.();
            toasts.dismiss();
          }}
        >
          Undo
        </button>
      ) : null}
    </div>
  );
}
