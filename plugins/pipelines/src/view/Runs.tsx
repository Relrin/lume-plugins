/**
 * The runs: each as a strip of its steps in the order they work, steps that work side
 * by side stacked, and under it whatever waits for the developer: a handoff to read
 * and pass on, an agent that stopped without its note, a step that failed.
 */

import { Badge, Button, cx, TextArea } from "@lume/plugin-kit";
import { type ReactNode, useEffect, useState } from "react";

import { columnsOf, runStep } from "../host/engine.ts";
import { noteFor, sourcesOf } from "../host/notes.ts";
import { CALLS, type Run, type RunStep, type Step } from "../shared.ts";
import { usePanel } from "./App.tsx";
import { ago, markOf, ordered, whoOf, wordsOf } from "./model.ts";

const RUN_TONES = { running: "info", done: "success", failed: "danger", stopped: "neutral" } as const;
const RUN_WORDS = { running: "Running", done: "Done", failed: "Failed", stopped: "Stopped" } as const;

export function Runs({ onHandOff, onPipelines }: { onHandOff: () => void; onPipelines: () => void }): ReactNode {
  const { shown } = usePanel();
  // The times shown move on while the panel is open.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  if (shown.runs.length === 0) {
    return (
      <div className="pl-empty">
        <strong>Nothing is running</strong>
        <span>
          Hand one agent&rsquo;s work to another, on this PC, in WSL or over SSH: the first writes a note of what it did
          when it is ready, and the second starts from it.
        </span>
        <div className="pl-row">
          <Button variant="primary" onClick={onHandOff}>
            Hand off…
          </Button>
          <Button onClick={onPipelines}>Pipelines</Button>
        </div>
      </div>
    );
  }
  return (
    <ul className="pl-list">
      {ordered(shown.runs).map((run) => (
        <RunCard key={run.id} run={run} now={now} />
      ))}
    </ul>
  );
}

function RunCard({ run, now }: { run: Run; now: number }): ReactNode {
  const { run: ask } = usePanel();
  const live = run.state === "running";
  const wanting = run.steps.filter((step) => step.state === "review" || step.needs !== undefined || step.state === "failed");
  return (
    <li className="pl-card" data-live={live}>
      <div className="pl-card-head">
        <span className="pl-name">{run.pipeline.name}</span>
        <Badge tone={RUN_TONES[run.state]}>{RUN_WORDS[run.state]}</Badge>
        <span className="lk-muted">{ago(run.ended ?? run.began, now)}</span>
        <span className="pl-grow" />
        {live ? (
          <Button size="small" variant="quiet" onClick={() => ask(CALLS.stop, { run: run.id })}>
            Stop
          </Button>
        ) : (
          <Button size="small" variant="quiet" onClick={() => ask(CALLS.forget, { run: run.id })}>
            Clear
          </Button>
        )}
      </div>
      <Strip run={run} />
      {run.state === "running" || run.state === "failed"
        ? wanting.map((step) => {
            const of = run.pipeline.steps.find((one) => one.id === step.id);
            if (!of) return null;
            return step.state === "review" ? (
              <ReviewCard key={step.id} run={run} step={of} />
            ) : (
              <NeedsCard key={step.id} run={run} step={of} state={step} />
            );
          })
        : null}
    </li>
  );
}

/** A run's steps, left to right in the order they work. */
function Strip({ run }: { run: Run }): ReactNode {
  const { shown, run: ask } = usePanel();
  const columns = columnsOf(run.pipeline);
  return (
    <div className="pl-strip lk-scroll" role="list" aria-label="Steps">
      {columns.map((column, at) => (
        <div key={column[0]?.id ?? at} className="pl-column" data-first={at === 0}>
          {column.map((step) => {
            const state = runStep(run, step.id) ?? { id: step.id, state: "waiting" as const };
            const who = whoOf(shown, step, state.pane);
            const pane = state.pane ?? (step.target.kind === "pane" ? step.target.pane : undefined);
            return (
              <button
                key={step.id}
                type="button"
                role="listitem"
                className="pl-step"
                data-mark={markOf(state)}
                disabled={pane === undefined}
                title={pane === undefined ? wordsOf(state) : `${wordsOf(state)}. Show this agent.`}
                onClick={() => ask(CALLS.show, { pane })}
              >
                <span className="pl-step-top">
                  <span className="pl-dot" aria-hidden="true" />
                  <span className="pl-step-name">{step.name}</span>
                </span>
                <span className="pl-step-who">
                  {who.agent} <span className="pl-host">{who.host}</span>
                </span>
                <span className="pl-step-state">
                  {wordsOf(state)}
                  {step.gate === "review" && step.after.length > 0 && state.state === "waiting" ? " · you review" : ""}
                </span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** A handoff that waits to be read: the notes, to change, the developer's words, and passing it on. */
function ReviewCard({ run, step }: { run: Run; step: Step }): ReactNode {
  const { shown, run: ask } = usePanel();
  const sources = sourcesOf(run, step);
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(sources.map((source) => [source.id, noteFor(run, step, source.id)])),
  );
  const [said, setSaid] = useState("");
  const to = whoOf(shown, step);
  const changed = (id: string): boolean => notes[id] !== undefined && notes[id] !== (runStep(run, id)?.note ?? "");
  const deliver = (): void => {
    const edited = Object.fromEntries(sources.filter((source) => changed(source.id)).map((source) => [source.id, notes[source.id] ?? ""]));
    ask(CALLS.deliver, { run: run.id, step: step.id, edited, said });
  };
  return (
    <section className="pl-review" aria-label={`Handoff to ${step.name}`}>
      <header className="pl-review-head">
        <span className="pl-review-title">Handoff to {step.name}</span>
        <span className="lk-muted">
          {to.agent} · {to.host}
        </span>
      </header>
      {sources.map((source) => {
        const from = whoOf(shown, source, runStep(run, source.id)?.pane);
        const excerpt = runStep(run, source.id)?.excerpt;
        return (
          <div key={source.id} className="pl-field">
            <label className="pl-label" htmlFor={`note-${run.id}-${source.id}`}>
              Note from {source.name}
              <span className="lk-muted">
                {from.agent} · {from.host}
                {changed(source.id) ? " · edited" : ""}
              </span>
            </label>
            <TextArea
              id={`note-${run.id}-${source.id}`}
              mono
              rows={10}
              spellCheck={false}
              value={notes[source.id] ?? ""}
              onChange={(event) => setNotes({ ...notes, [source.id]: event.target.value })}
            />
            {step.include.session === true && excerpt !== undefined && excerpt !== "" ? (
              <details className="pl-excerpt">
                <summary>The end of its session goes with it</summary>
                <pre className="lk-mono lk-scroll">{excerpt}</pre>
              </details>
            ) : null}
          </div>
        );
      })}
      {step.comment?.trim() ? (
        <div className="pl-field">
          <span className="pl-label">Your standing comment for this step</span>
          <div className="pl-quote">{step.comment.trim()}</div>
        </div>
      ) : null}
      <div className="pl-field">
        <label className="pl-label" htmlFor={`said-${run.id}-${step.id}`}>
          Your comments
          <span className="lk-muted">given to the agent as your instructions</span>
        </label>
        <TextArea
          id={`said-${run.id}-${step.id}`}
          rows={3}
          placeholder="What should it pay attention to? What should it leave alone?"
          value={said}
          onChange={(event) => setSaid(event.target.value)}
        />
      </div>
      <div className="pl-actions">
        <Button variant="quiet" onClick={() => ask(CALLS.skip, { run: run.id, step: step.id })}>
          Skip this step
        </Button>
        <span className="pl-grow" />
        <Button variant="primary" onClick={deliver}>
          Deliver to {to.agent}
        </Button>
      </div>
    </section>
  );
}

/** A step that cannot go on by itself: what is wrong, and what can be done about it. */
function NeedsCard({ run, step, state }: { run: Run; step: Step; state: RunStep }): ReactNode {
  const { run: ask } = usePanel();
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const pane = state.pane ?? (step.target.kind === "pane" ? step.target.pane : undefined);
  const args = { run: run.id, step: step.id };
  return (
    <section className={cx("pl-needs", state.state === "failed" && "pl-needs-bad")} aria-label={step.name}>
      <div className="pl-needs-text">
        <strong>{step.name}</strong>
        <span>{state.message ?? wordsOf(state)}</span>
      </div>
      {writing ? (
        <>
          <TextArea
            mono
            rows={6}
            autoFocus
            placeholder="The note to hand on in its place: what changed, what the next agent needs to know, how to verify."
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="pl-actions">
            <Button variant="quiet" onClick={() => setWriting(false)}>
              Cancel
            </Button>
            <span className="pl-grow" />
            <Button variant="primary" disabled={note.trim() === ""} onClick={() => ask(CALLS.finish, { ...args, note })}>
              Take it as done
            </Button>
          </div>
        </>
      ) : (
        <div className="pl-actions">
          {pane !== undefined ? (
            <Button size="small" onClick={() => ask(CALLS.show, { pane })}>
              Show agent
            </Button>
          ) : null}
          <span className="pl-grow" />
          <Button size="small" variant="quiet" onClick={() => ask(CALLS.skip, args)}>
            Skip
          </Button>
          <Button size="small" variant="quiet" onClick={() => setWriting(true)}>
            Write the note myself
          </Button>
          {state.needs !== "answer" ? (
            <Button size="small" variant="primary" onClick={() => ask(CALLS.retry, args)}>
              {state.state === "failed" ? "Try again" : "Ask again"}
            </Button>
          ) : null}
        </div>
      )}
    </section>
  );
}
