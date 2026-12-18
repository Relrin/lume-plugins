/**
 * Making a pipeline, or changing one: its steps as a list, each with its agent, what it
 * is asked, the steps it waits for, and whether its handoff waits for the developer.
 * Steps that wait for the same step work side by side; a step that waits for several
 * starts when all of them are done.
 */

import { Button, Segmented, Switch, TextArea } from "@lume/plugin-kit";
import { type ReactNode, useState } from "react";

import { problemOf } from "../host/engine.ts";
import { CALLS, type Gate, type Pipeline, type Step, type Target } from "../shared.ts";
import { usePanel } from "./App.tsx";
import { valueOf } from "./model.ts";
import { TargetSelect } from "./TargetSelect.tsx";

/** A step while it is being written: its agent may not be chosen yet. */
interface Draft {
  readonly id: string;
  readonly name: string;
  readonly target: Target | null;
  readonly task: string;
  readonly after: readonly string[];
  readonly gate: Gate;
  readonly session: boolean;
  readonly comment: string;
  readonly cwd: string;
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

function draftOf(step: Step): Draft {
  return {
    id: step.id,
    name: step.name,
    target: step.target,
    task: step.task ?? "",
    after: step.after,
    gate: step.gate,
    session: step.include.session === true,
    comment: step.comment ?? "",
    cwd: step.target.kind === "start" ? (step.target.cwd ?? "") : "",
  };
}

function blank(after: readonly string[], count: number): Draft {
  return {
    id: newId("step"),
    name: `Step ${count + 1}`,
    target: null,
    task: "",
    after,
    gate: "review",
    session: false,
    comment: "",
    cwd: "",
  };
}

function stepOf(draft: Draft, target: Target): Step {
  const cwd = draft.cwd.trim();
  return {
    id: draft.id,
    name: draft.name.trim(),
    target: target.kind === "start" && cwd !== "" ? { ...target, cwd } : target,
    after: draft.after,
    gate: draft.gate,
    include: { comments: true, ...(draft.session ? { session: true } : {}) },
    ...(draft.task.trim() !== "" ? { task: draft.task.trim() } : {}),
    ...(draft.comment.trim() !== "" ? { comment: draft.comment.trim() } : {}),
  };
}

export function Builder({ pipeline, onClose }: { pipeline: Pipeline | null; onClose: () => void }): ReactNode {
  const { call } = usePanel();
  const [name, setName] = useState(pipeline?.name ?? "");
  const [steps, setSteps] = useState<readonly Draft[]>(() => pipeline?.steps.map(draftOf) ?? [blank([], 0)]);
  const [saving, setSaving] = useState(false);

  const set = (id: string, change: Partial<Draft>): void =>
    setSteps(steps.map((step) => (step.id === id ? { ...step, ...change } : step)));
  const remove = (id: string): void =>
    setSteps(steps.filter((step) => step.id !== id).map((step) => ({ ...step, after: step.after.filter((one) => one !== id) })));
  const add = (): void => {
    const last = steps[steps.length - 1];
    setSteps([...steps, blank(last ? [last.id] : [], steps.length)]);
  };

  const unchosen = steps.find((step) => step.target === null);
  const made: Pipeline = {
    id: pipeline?.id ?? newId("pipeline"),
    name: name.trim(),
    steps: steps.flatMap((step) => (step.target === null ? [] : [stepOf(step, step.target)])),
  };
  // A new agent in WSL starts in a folder there: without one it would open in a folder of this PC.
  const homeless = steps.find((step) => step.target?.kind === "start" && step.target.machine !== undefined && step.cwd.trim() === "");
  const problem = unchosen
    ? `Choose an agent for "${unchosen.name || "a step"}".`
    : homeless
      ? `Give "${homeless.name || "a step"}" the folder its new agent starts in.`
      : problemOf(made);

  const save = (): void => {
    if (problem !== null) return;
    setSaving(true);
    call(CALLS.save, { pipeline: made })
      .then(onClose)
      .catch(() => {})
      .finally(() => setSaving(false));
  };

  return (
    // Not a form: the panel's frame may run scripts and nothing else, so a form in it is never sent.
    <div className="pl-form">
      <h2 className="pl-title">{pipeline ? "Edit pipeline" : "New pipeline"}</h2>
      <div className="pl-field">
        <label className="pl-label" htmlFor="pl-name">
          Name
        </label>
        <input
          id="pl-name"
          className="pl-input"
          value={name}
          maxLength={80}
          placeholder="Backend, then client"
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <ol className="pl-steps">
        {steps.map((step, at) => (
          <li key={step.id} className="pl-step-edit">
            <div className="pl-card-head">
              <span className="pl-number">{at + 1}</span>
              <input
                className="pl-input"
                aria-label="Step name"
                value={step.name}
                maxLength={60}
                onChange={(event) => set(step.id, { name: event.target.value })}
              />
              {steps.length > 1 ? (
                <Button type="button" size="small" variant="quiet" onClick={() => remove(step.id)}>
                  Remove
                </Button>
              ) : null}
            </div>
            <div className="pl-field">
              <label className="pl-label" htmlFor={`agent-${step.id}`}>
                Agent
              </label>
              <TargetSelect
                id={`agent-${step.id}`}
                value={step.target ? valueOf(step.target) : ""}
                {...(step.target ? { kept: step.target } : {})}
                onChange={(_value, target) => set(step.id, { target })}
              />
            </div>
            {step.target?.kind === "start" ? (
              <div className="pl-field">
                <label className="pl-label" htmlFor={`cwd-${step.id}`}>
                  Folder
                  <span className="lk-muted">
                    {step.target.machine !== undefined ? `on ${step.target.machineLabel ?? "that machine"}` : "optional; where the new agent starts"}
                  </span>
                </label>
                <input
                  id={`cwd-${step.id}`}
                  className="pl-input lk-mono"
                  value={step.cwd}
                  spellCheck={false}
                  placeholder={step.target.machine !== undefined ? "/home/you/code/backend" : "D:\\Code\\client"}
                  onChange={(event) => set(step.id, { cwd: event.target.value })}
                />
              </div>
            ) : null}
            <div className="pl-field">
              <label className="pl-label" htmlFor={`task-${step.id}`}>
                What it is asked to do
                {at > 0 ? <span className="lk-muted">optional; it is handed the notes either way</span> : null}
              </label>
              <TextArea
                id={`task-${step.id}`}
                rows={3}
                value={step.task}
                onChange={(event) => set(step.id, { task: event.target.value })}
              />
            </div>
            {steps.length > 1 ? (
              <div className="pl-field">
                <span className="pl-label">
                  Starts after
                  <span className="lk-muted">none: it starts with the run</span>
                </span>
                <div className="pl-chips">
                  {steps
                    .filter((other) => other.id !== step.id)
                    .map((other) => {
                      const on = step.after.includes(other.id);
                      return (
                        <button
                          key={other.id}
                          type="button"
                          className="pl-chip"
                          aria-pressed={on}
                          onClick={() =>
                            set(step.id, { after: on ? step.after.filter((one) => one !== other.id) : [...step.after, other.id] })
                          }
                        >
                          {other.name || "Unnamed step"}
                        </button>
                      );
                    })}
                </div>
              </div>
            ) : null}
            {step.after.length > 0 ? (
              <>
                <div className="pl-field">
                  <span className="pl-label">When the notes before it are ready</span>
                  <Segmented<Gate>
                    label="When the notes before it are ready"
                    full
                    value={step.gate}
                    onChange={(gate) => set(step.id, { gate })}
                    options={[
                      { value: "review", label: "I review them first" },
                      { value: "auto", label: "Pass them on at once" },
                    ]}
                  />
                </div>
                <div className="pl-field">
                  <label className="pl-label" htmlFor={`comment-${step.id}`}>
                    Your standing comment
                    <span className="lk-muted">optional; goes with every handoff into this step</span>
                  </label>
                  <TextArea
                    id={`comment-${step.id}`}
                    rows={2}
                    value={step.comment}
                    onChange={(event) => set(step.id, { comment: event.target.value })}
                  />
                </div>
                <label className="pl-toggle">
                  <Switch checked={step.session} onChange={(session) => set(step.id, { session })} label="Add the end of the sessions" />
                  <span>
                    Add the end of the earlier agents&rsquo; sessions
                    <span className="lk-muted"> to the notes</span>
                  </span>
                </label>
              </>
            ) : null}
          </li>
        ))}
      </ol>
      <Button type="button" onClick={add} disabled={steps.length >= 12}>
        Add a step
      </Button>
      {problem !== null && name.trim() !== "" ? <div className="pl-hint">{problem}</div> : null}
      <div className="pl-actions">
        <Button type="button" variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <span className="pl-grow" />
        <Button variant="primary" onClick={save} disabled={problem !== null || saving}>
          Save
        </Button>
      </div>
    </div>
  );
}
