/**
 * Handing one agent's work to another without a pipeline made first. The first agent
 * goes on with what it is doing; when it is ready it is asked for its note, and the
 * second starts from that: at once, or after the developer has read it.
 */

import { Button, Segmented, Switch, TextArea } from "@lume/plugin-kit";
import { type ReactNode, useState } from "react";

import { CALLS, type Gate, type HandOff } from "../shared.ts";
import { usePanel } from "./App.tsx";
import { targetChoices } from "./model.ts";
import { TargetSelect } from "./TargetSelect.tsx";

export function HandOffForm({ from, onClose, onStarted }: { from?: string; onClose: () => void; onStarted: () => void }): ReactNode {
  const { shown, call } = usePanel();
  const [source, setSource] = useState(from ?? shown.agents[0]?.pane ?? "");
  const [to, setTo] = useState("");
  const [gate, setGate] = useState<Gate>("review");
  const [task, setTask] = useState("");
  const [comment, setComment] = useState("");
  const [session, setSession] = useState(false);
  const [cwd, setCwd] = useState("");
  const [starting, setStarting] = useState(false);

  const choices = targetChoices(shown, source);
  const chosen = [...choices.open, ...choices.fresh].find((one) => one.value === to)?.target;
  const target = chosen?.kind === "start" && cwd.trim() !== "" ? { ...chosen, cwd: cwd.trim() } : chosen;
  // A new agent in WSL starts in a folder there: without one it would open in a folder of this PC.
  const homeless = target?.kind === "start" && target.machine !== undefined && target.cwd === undefined;

  if (shown.agents.length === 0) {
    return (
      <div className="pl-empty">
        <strong>No agent is running</strong>
        <span>Start a coding agent in a pane first; its work is what is handed on.</span>
        <Button onClick={onClose}>Back</Button>
      </div>
    );
  }

  const start = (): void => {
    if (target === undefined) return;
    const asked: HandOff = { from: source, to: target, gate, task, comment, session };
    setStarting(true);
    call(CALLS.handOff, asked)
      .then(onStarted)
      .catch(() => {})
      .finally(() => setStarting(false));
  };

  return (
    // Not a form: the panel's frame may run scripts and nothing else, so a form in it is never sent.
    <div className="pl-form">
      <h2 className="pl-title">Hand off to another agent</h2>
      <div className="pl-field">
        <label className="pl-label" htmlFor="ho-from">
          From
          <span className="lk-muted">it finishes what it is doing, then writes its note</span>
        </label>
        <select id="ho-from" className="pl-select" value={source} onChange={(event) => setSource(event.target.value)}>
          {shown.agents.map((agent) => (
            <option key={agent.pane} value={agent.pane}>
              {agent.label} · {agent.host}
              {agent.title.trim() !== "" && agent.title !== agent.label ? ` · ${agent.title.slice(0, 40)}` : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="pl-field">
        <label className="pl-label" htmlFor="ho-to">
          To
        </label>
        <TargetSelect id="ho-to" value={to} onChange={setTo} except={source} />
      </div>
      {chosen?.kind === "start" ? (
        <div className="pl-field">
          <label className="pl-label" htmlFor="ho-cwd">
            Folder
            <span className="lk-muted">
              {chosen.machine !== undefined ? `on ${chosen.machineLabel ?? "that machine"}` : "optional; where the new agent starts"}
            </span>
          </label>
          <input
            id="ho-cwd"
            className="pl-input lk-mono"
            value={cwd}
            spellCheck={false}
            placeholder={chosen.machine !== undefined ? "/home/you/code/backend" : "D:\\Code\\client"}
            onChange={(event) => setCwd(event.target.value)}
          />
        </div>
      ) : null}
      <div className="pl-field">
        <label className="pl-label" htmlFor="ho-task">
          What it should do with it
          <span className="lk-muted">optional</span>
        </label>
        <TextArea
          id="ho-task"
          rows={3}
          placeholder="Update the client for the API changes the backend agent made."
          value={task}
          onChange={(event) => setTask(event.target.value)}
        />
      </div>
      <div className="pl-field">
        <label className="pl-label" htmlFor="ho-comment">
          Your comments
          <span className="lk-muted">optional; they go with the note as your instructions</span>
        </label>
        <TextArea id="ho-comment" rows={2} value={comment} onChange={(event) => setComment(event.target.value)} />
      </div>
      <div className="pl-field">
        <span className="pl-label">When the note is ready</span>
        <Segmented<Gate>
          label="When the note is ready"
          full
          value={gate}
          onChange={setGate}
          options={[
            { value: "review", label: "I review it first", title: "You read the note, change it if you like, and deliver it." },
            { value: "auto", label: "Pass it on at once", title: "The second agent starts as soon as the note is written." },
          ]}
        />
      </div>
      <label className="pl-toggle">
        <Switch checked={session} onChange={setSession} label="Add the end of the session" />
        <span>
          Add the end of the first agent&rsquo;s session
          <span className="lk-muted"> for more context than the note alone gives</span>
        </span>
      </label>
      <div className="pl-actions">
        <Button type="button" variant="quiet" onClick={onClose}>
          Cancel
        </Button>
        <span className="pl-grow" />
        <Button variant="primary" onClick={start} disabled={target === undefined || homeless || source === "" || starting}>
          {starting ? "Starting…" : "Start"}
        </Button>
      </div>
    </div>
  );
}
