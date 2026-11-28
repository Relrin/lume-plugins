/**
 * "Ask another agent to review": a popover that starts an agent reviewing the file on
 * show, the session the list is filtered to, or every change, in a chat of its own. What
 * it finds comes back as notes on the lines, which go nowhere until the user sends them.
 */

import { Popover, Segmented, Switch } from "@lume/plugin-kit";
import { useState } from "react";

import { type Args, CALLS, type Snapshot } from "../shared.ts";
import { Icon } from "./icons.tsx";
import { count, sourceOf } from "./model.ts";
import { useReview } from "./store.tsx";

type What = Args["startReview"]["what"];

export function AskReviewer({ snapshot, path }: { snapshot: Snapshot; path: string | null }) {
  const { call } = useReview();
  const [open, setOpen] = useState(false);
  const starts = snapshot.repository?.machine === undefined ? snapshot.starts : [];
  const [picked, setPicked] = useState(0);
  const source = sourceOf(snapshot, snapshot.filter);
  const all = new Set(snapshot.files.map((file) => file.path)).size;
  const whats: { value: What; label: string; hint: string }[] = [
    ...(path === null ? [] : [{ value: "file" as const, label: "This file", hint: path.slice(path.lastIndexOf("/") + 1) }]),
    ...(source === undefined
      ? []
      : [{ value: "session" as const, label: "This session", hint: `${source.title}: ${count(source.files.length, "file")}` }]),
    { value: "all", label: "All changes", hint: count(all, "file") },
  ];
  const [what, setWhat] = useState<What>(whats[0]?.value ?? "all");
  const chosen = whats.find((one) => one.value === what) ?? whats[0];
  const [focus, setFocus] = useState("");
  const [notes, setNotes] = useState(true);
  const [busy, setBusy] = useState(false);
  if (starts.length === 0 || all === 0) return null;
  const start = starts[Math.min(picked, starts.length - 1)];
  const begin = () => {
    if (start === undefined || chosen === undefined || busy) return;
    setBusy(true);
    call(CALLS.startReview, {
      start: { agent: start.agent, ...(start.profile === undefined ? {} : { profile: start.profile }) },
      what: chosen.value,
      ...(chosen.value === "file" && path !== null ? { path } : {}),
      focus,
      notes,
    } satisfies Args["startReview"])
      .then(
        () => {
          setOpen(false);
          setFocus("");
        },
        () => undefined,
      )
      .finally(() => setBusy(false));
  };
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align="end"
      label="Ask another agent to review"
      className="rv-pop rv-askpop"
      anchor={
        <button
          type="button"
          className="rv-ib"
          data-on={open}
          aria-label="Ask another agent to review"
          title="Ask another agent to review"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <Icon name="send" size={13} weight={2} />
        </button>
      }
    >
      <div className="rv-ask-t">Ask another agent to review</div>
      <div className="rv-dim rv-ask-s">
        They read the diff and your notes, then leave findings on the lines. Nothing changes until you
        forward them.
      </div>
      <span className="rv-pl">Reviewer</span>
      <select
        className="rv-ask-sel"
        aria-label="Reviewer"
        value={String(Math.min(picked, starts.length - 1))}
        onChange={(event) => setPicked(Number(event.target.value))}
      >
        {starts.map((one, at) => (
          <option key={`${one.agent}:${one.profile ?? ""}`} value={String(at)}>
            {one.label}
          </option>
        ))}
      </select>
      <span className="rv-pl">What to review</span>
      <Segmented
        full
        label="What to review"
        value={chosen?.value ?? "all"}
        onChange={(value) => setWhat(value)}
        options={whats.map((one) => ({ value: one.value, label: one.label }))}
      />
      {chosen && <div className="rv-dim rv-ask-hint">{chosen.hint}</div>}
      <span className="rv-pl">Focus</span>
      <input
        className="rv-ask-focus"
        aria-label="Focus"
        placeholder="Optional: what to look at most"
        value={focus}
        maxLength={500}
        onChange={(event) => setFocus(event.target.value)}
      />
      <label className="rv-swrow">
        Include my notes
        <Switch checked={notes} onChange={setNotes} label="Include my notes" />
      </label>
      <div className="rv-crow rv-ask-foot">
        <span className="rv-dim">Runs as a new session in {snapshot.repository?.name ?? "this repository"}</span>
        <span className="rv-space" />
        <button type="button" className="rv-btn rv-sm rv-pri" data-off={busy} onClick={begin}>
          Start review
        </button>
      </div>
    </Popover>
  );
}
