/**
 * The agents on this machine, the profiles they are run with, and what each job uses.
 * Everything can be set for the user; what new sessions and jobs use and which agents
 * are on can also be set for the workspace in use alone, over the user's.
 *
 * The page is shown in a pane, and on the plugin's page in the settings window, where
 * the window has already said whose settings these are.
 */

import { Segmented, useHostEvent, useView } from "@lume/plugin-kit";
import { useCallback, useEffect, useRef, useState } from "react";

import { CALLS, type Config, EVENTS, type Job, type SettingsSnapshot, type WorkspaceConfig } from "../../shared.ts";
import { said } from "../common.tsx";
import { Agents } from "./Agents.tsx";
import { Jobs } from "./Jobs.tsx";
import { lookedText, type Scope } from "./model.ts";
import { NewSessions } from "./NewSessions.tsx";
import type { Page } from "./parts.tsx";
import { type Draft, Profiles } from "./Profiles.tsx";
import { ToastLine, useToasts } from "./toast.tsx";

/** How long a row or a tile that was just changed stays tinted. */
const FLASH_MS = 900;

export function SettingsView() {
  const view = useView();
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [scope, setScope] = useState<Scope>("user");
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [flashed, setFlashed] = useState<{ profile?: string; job?: Job } | null>(null);
  const toasts = useToasts();
  const latest = useRef<SettingsSnapshot | null>(null);
  latest.current = snapshot;

  useEffect(() => {
    if (flashed === null) return undefined;
    const timer = setTimeout(() => setFlashed(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashed]);

  const load = useCallback(
    (look: boolean) => {
      const before = latest.current;
      if (look) setLooking(true);
      view.host.call<SettingsSnapshot>(CALLS.settingsGet, { look }).then(
        (next) => {
          setSnapshot(next);
          setLooking(false);
          if (look && before) toasts.say(lookedText(before.agents, next.agents));
        },
        (error: unknown) => {
          setProblem(said(error));
          setLooking(false);
        },
      );
    },
    [view, toasts.say],
  );
  useEffect(() => load(false), [load]);
  useHostEvent<SettingsSnapshot>(EVENTS.settings, setSnapshot);

  if (snapshot === null) {
    return (
      <div className="cs" aria-busy={problem === null}>
        {problem ? <p className="ca-failed">The settings could not be read: {problem}</p> : null}
      </div>
    );
  }

  const { config, workspace } = snapshot;
  const here: WorkspaceConfig = config.workspaces[workspace.key] ?? {};
  // Shown at once as it was asked for; what the plugin's code kept comes back after.
  const save = (next: Config) => {
    setSnapshot({ ...snapshot, config: next });
    view.host.call(CALLS.settingsSet, { config: next } as never).catch((error: unknown) => setProblem(said(error)));
  };
  const page: Page = {
    snapshot,
    scope,
    config,
    here,
    install: view.plugin,
    save,
    setHere: (patch) => save({ ...config, workspaces: { ...config.workspaces, [workspace.key]: { ...here, ...patch } } }),
    say: toasts.say,
    copy: (text, done = "Copied") => {
      view.host.call(CALLS.copy, { text }).then(
        () => toasts.say(done),
        (error: unknown) => setProblem(said(error)),
      );
    },
    allow: (program) => {
      view.host.call<boolean>(CALLS.allow, { program }).then(
        (granted) => {
          if (!granted) setProblem(`${program} was not allowed, so that agent cannot be started.`);
          else load(true);
        },
        (error: unknown) => setProblem(said(error)),
      );
    },
    allowOn: (machine, label) => {
      view.host.call<boolean>(CALLS.allowOn, { machine }).then(
        (granted) => {
          if (!granted) setProblem(`Agents were not allowed to run in ${label}.`);
          else load(true);
        },
        (error: unknown) => setProblem(said(error)),
      );
    },
  };
  // On the settings window's page the window names the page itself.
  const embedded = view.place === "settings";

  return (
    <div className="cs">
      <div className="cs-page">
        <header className="cs-hd">
          <div>
            {embedded ? null : <h1>Coding agents</h1>}
            <p>Which agents Lume offers, the profiles you run them with, and what each job uses.</p>
          </div>
          <span className="ca-grow" />
          <Segmented<Scope>
            label="Applies to"
            value={scope}
            onChange={(next) => {
              setScope(next);
              setDraft(null);
            }}
            options={[
              { value: "user", label: "For you" },
              { value: "workspace", label: "This workspace", title: workspace.root ?? workspace.name },
            ]}
          />
        </header>
        {scope === "workspace" ? (
          <p className="cs-scope">
            What is set here holds in <b>{workspace.name}</b>
            {workspace.root ? <span className="ca-mono"> ({workspace.root})</span> : null} alone, over what is set for you. Anything left alone follows yours.
          </p>
        ) : null}
        {problem ? (
          <div className="cs-note bad" role="alert">
            <span>{problem}</span>
            <span className="ca-grow" />
            <button type="button" className="ca-btn sm" onClick={() => setProblem(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        <NewSessions page={page} />
        <Agents page={page} looking={looking} onLook={() => load(true)} />
        <Profiles page={page} draft={draft} setDraft={setDraft} flashed={flashed?.profile ?? null} onFlash={(profile) => setFlashed({ profile })} />
        <Jobs
          page={page}
          flashed={flashed?.job ?? null}
          onChanged={(job, profile) => {
            setFlashed({ job });
            // The open editor's chips say the same as the tiles.
            if (draft === null || draft.id === null) return;
            const on = profile === draft.id;
            const has = draft.jobs.includes(job);
            if (on && !has) setDraft({ ...draft, jobs: [...draft.jobs, job] });
            if (!on && has) setDraft({ ...draft, jobs: draft.jobs.filter((one) => one !== job) });
          }}
        />
      </div>
      <ToastLine toasts={toasts} />
    </div>
  );
}
