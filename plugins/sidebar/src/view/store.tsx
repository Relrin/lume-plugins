/**
 * What the sidebar's parts share: the snapshot the plugin's code keeps, the way to ask
 * the code to act, and the one line at the bottom that says what went wrong.
 */

import { HostError, useHostEvent, useView } from "@lume/plugin-kit";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { CALLS, EVENTS, type Snapshot } from "../shared.ts";

/** How long a problem stays said. */
const PROBLEM_MS = 6000;

export interface Side {
  readonly snapshot: Snapshot | null;
  /** Asks the plugin's code to act; a failure is said at the bottom of the view. */
  run(name: string, args?: unknown): void;
  /** Asks the plugin's code to act, for its answer; a failure is said, and the answer is null. */
  ask<T>(name: string, args?: unknown): Promise<T | null>;
  readonly problem: string | null;
}

const SideContext = createContext<Side | null>(null);

export function useSide(): Side {
  const side = useContext(SideContext);
  if (side === null) throw new Error("useSide is used inside a SideProvider");
  return side;
}

function words(error: unknown): string {
  if (error instanceof HostError || error instanceof Error) return error.message;
  return String(error);
}

/** Gives the sidebar a store of someone else's: the settings page's preview, with its sample. */
export function SideFrom({ side, children }: { side: Side; children: ReactNode }) {
  return <SideContext.Provider value={side}>{children}</SideContext.Provider>;
}

export function SideProvider({ children }: { children: ReactNode }) {
  const view = useView();
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  const take = useCallback(
    (now: Snapshot) => setSnapshot((before) => (before === null || now.revision >= before.revision ? now : before)),
    [],
  );
  const say = useCallback((message: string) => {
    setProblem(message);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setProblem(null), PROBLEM_MS);
  }, []);

  useHostEvent<Snapshot>(EVENTS.snapshot, take);
  useHostEvent<string>(EVENTS.problem, say);
  useEffect(() => {
    view.host.call<Snapshot>(CALLS.snapshot).then(take, () => undefined);
  }, [view, take]);

  const run = useCallback(
    (name: string, args?: unknown) => {
      view.host.call(name, args ?? null).catch((error: unknown) => say(words(error)));
    },
    [view, say],
  );

  const ask = useCallback(
    <T,>(name: string, args?: unknown) =>
      view.host.call<T>(name, args ?? null).then(
        (answer) => answer,
        (error: unknown) => {
          say(words(error));
          return null;
        },
      ),
    [view, say],
  );

  const side = useMemo(() => ({ snapshot, run, ask, problem }), [snapshot, run, ask, problem]);
  return <SideContext.Provider value={side}>{children}</SideContext.Provider>;
}
