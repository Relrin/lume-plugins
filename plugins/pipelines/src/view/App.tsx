/**
 * The Pipelines panel: the runs, with the handoffs that wait to be read, and the
 * pipelines that can be run. Everything it shows is kept by the plugin's code, which
 * says when it changed; the panel asks again and draws what it is given.
 */

import { Button, HostError, Tabs, useHostEvent, useView, useViewState } from "@lume/plugin-kit";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";

import { columnsOf, waitingCount } from "../host/engine.ts";
import { CALLS, EVENTS, type Pipeline, type Shown } from "../shared.ts";
import { Builder } from "./Builder.tsx";
import { HandOffForm } from "./HandOff.tsx";
import { Runs } from "./Runs.tsx";

const EMPTY: Shown = { pipelines: [], runs: [], agents: [], starts: [], machines: [], ready: true };

/** How long what went wrong stays in sight. */
const PROBLEM_MS = 7000;

export interface Panel {
  readonly shown: Shown;
  /** Asks the plugin's code for something. A failure is said in the panel, and thrown. */
  call<T = unknown>(name: string, args?: unknown): Promise<T>;
  /** The same, for when nothing more is done with the answer or the failure. */
  run(name: string, args?: unknown): void;
}

const PanelContext = createContext<Panel | null>(null);

export function usePanel(): Panel {
  const panel = useContext(PanelContext);
  if (panel === null) throw new Error("usePanel is used inside the panel");
  return panel;
}

type Tab = "runs" | "pipelines";
/** What is open over the lists: the hand-off form, or a pipeline being made or changed. */
type Open = { kind: "hand-off"; from?: string } | { kind: "edit"; pipeline: Pipeline | null } | null;

export function App(): ReactNode {
  const view = useView();
  const [shown, setShown] = useState<Shown | null>(null);
  const [tab, setTab] = useViewState<Tab>("runs");
  const [open, setOpen] = useState<Open>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const asked = useRef(0);
  const clearing = useRef<number | undefined>(undefined);

  const say = useCallback((message: string) => {
    setProblem(message);
    window.clearTimeout(clearing.current);
    clearing.current = window.setTimeout(() => setProblem(null), PROBLEM_MS);
  }, []);

  const read = useCallback(() => {
    view.host
      .call<Shown>(CALLS.state)
      .then(setShown)
      .catch((error: unknown) => say(error instanceof Error ? error.message : String(error)));
  }, [view, say]);

  useEffect(read, [read]);
  useHostEvent(EVENTS.changed, read);

  // "Hand off to…" was chosen in a pane's menu: its form opens, once for each asking.
  useEffect(() => {
    const ask = shown?.ask;
    if (!ask || ask.nonce === asked.current) return;
    asked.current = ask.nonce;
    setOpen({ kind: "hand-off", from: ask.from });
  }, [shown?.ask]);

  const panel = useMemo<Panel>(() => {
    const call = async <T,>(name: string, args?: unknown): Promise<T> => {
      try {
        return await view.host.call<T>(name, args);
      } catch (error) {
        say(error instanceof HostError || error instanceof Error ? error.message : String(error));
        throw error;
      }
    };
    return { shown: shown ?? EMPTY, call, run: (name, args) => void call(name, args).catch(() => {}) };
  }, [shown, view, say]);

  if (shown === null) return <div className="pl-empty">Reading…</div>;

  const waiting = waitingCount(shown.runs);
  return (
    <PanelContext.Provider value={panel}>
      <div className="pl-panel">
        <header className="pl-top">
          <Tabs<Tab>
            label="Pipelines"
            value={tab}
            onChange={(next) => {
              // A form that is open lies over both lists: choosing a list puts it away.
              setOpen(null);
              setTab(next);
            }}
            tabs={[
              { id: "runs", label: "Runs", ...(waiting > 0 ? { count: waiting } : {}) },
              { id: "pipelines", label: "Pipelines", ...(shown.pipelines.length > 0 ? { count: shown.pipelines.length } : {}) },
            ]}
          />
          <span className="pl-grow" />
          {open === null && shown.ready ? (
            tab === "runs" ? (
              <Button size="small" onClick={() => setOpen({ kind: "hand-off" })}>
                Hand off…
              </Button>
            ) : (
              <Button size="small" onClick={() => setOpen({ kind: "edit", pipeline: null })}>
                New pipeline
              </Button>
            )
          ) : null}
        </header>
        <main className="pl-body lk-scroll">
          {!shown.ready ? (
            <div className="pl-empty">
              <strong>Coding agents is needed</strong>
              <span>Pipelines run the agents that the Coding agents plugin knows. Install it, or turn it on, and open this panel again.</span>
            </div>
          ) : open?.kind === "hand-off" ? (
            <HandOffForm
              {...(open.from !== undefined ? { from: open.from } : {})}
              onClose={() => setOpen(null)}
              onStarted={() => {
                setOpen(null);
                setTab("runs");
              }}
            />
          ) : open?.kind === "edit" ? (
            <Builder pipeline={open.pipeline} onClose={() => setOpen(null)} />
          ) : tab === "runs" ? (
            <Runs onHandOff={() => setOpen({ kind: "hand-off" })} onPipelines={() => setTab("pipelines")} />
          ) : (
            <Pipelines
              onEdit={(pipeline) => setOpen({ kind: "edit", pipeline })}
              onRan={() => setTab("runs")}
            />
          )}
        </main>
        {problem !== null ? (
          <div className="pl-problem" role="alert">
            {problem}
          </div>
        ) : null}
      </div>
    </PanelContext.Provider>
  );
}

/** The pipelines that are kept: each to run, to change or to delete. */
function Pipelines({ onEdit, onRan }: { onEdit: (pipeline: Pipeline | null) => void; onRan: () => void }): ReactNode {
  const { shown, call, run } = usePanel();
  const [starting, setStarting] = useState<string | null>(null);
  if (shown.pipelines.length === 0) {
    return (
      <div className="pl-empty">
        <strong>No pipelines yet</strong>
        <span>
          A pipeline names your agents and the order they work in. Each hands the next a note of what it did: at once, or
          after you have read it.
        </span>
        <Button variant="primary" onClick={() => onEdit(null)}>
          New pipeline
        </Button>
      </div>
    );
  }
  return (
    <ul className="pl-list">
      {shown.pipelines.map((pipeline) => (
        <li key={pipeline.id} className="pl-card">
          <div className="pl-card-head">
            <span className="pl-name">{pipeline.name}</span>
            <span className="lk-muted">
              {pipeline.steps.length} {pipeline.steps.length === 1 ? "step" : "steps"}
            </span>
            <span className="pl-grow" />
            <Button size="small" variant="quiet" onClick={() => run(CALLS.remove, { id: pipeline.id })}>
              Delete
            </Button>
            <Button size="small" variant="quiet" onClick={() => onEdit(pipeline)}>
              Edit
            </Button>
            <Button
              size="small"
              variant="primary"
              disabled={starting !== null}
              onClick={() => {
                setStarting(pipeline.id);
                call(CALLS.run, { id: pipeline.id })
                  .then(onRan)
                  .catch(() => {})
                  .finally(() => setStarting(null));
              }}
            >
              {starting === pipeline.id ? "Starting…" : "Run"}
            </Button>
          </div>
          <div className="pl-chain lk-muted">
            {columnsOf(pipeline)
              .map((column) => column.map((step) => step.name).join(" + "))
              .join("  →  ")}
          </div>
        </li>
      ))}
    </ul>
  );
}
