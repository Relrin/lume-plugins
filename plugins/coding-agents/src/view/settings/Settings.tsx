/**
 * The agents on this machine, the profiles and the defaults. Each can be set for the
 * user, and the defaults and which agents are on also for the workspace in use alone,
 * over the user's.
 */

import { useHostEvent, useView } from "@lume/plugin-kit";
import { useCallback, useEffect, useState } from "react";

import { commandLine, parseArgs, parseCommand, validProgram } from "../../host/agents.ts";
import {
  AGENT_MODES,
  type AgentDef,
  type AgentMode,
  type AgentOverride,
  type AgentRow,
  CALLS,
  type Config,
  type Defaults,
  type Effort,
  EFFORT_LABELS,
  EVENTS,
  type Job,
  JOB_LABELS,
  JOBS,
  MODE_LABELS,
  NOTES_MAX,
  type Profile,
  type ProfileLists,
  type SettingsSnapshot,
  type Uses,
  type ViewKind,
} from "../../shared.ts";
import { cx, Icon, said } from "../common.tsx";

type Scope = "user" | "workspace";

function slug(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "item";
  let id = base;
  for (let n = 2; taken.includes(id); n += 1) id = `${base}-${n}`;
  return id;
}

function Switch({ on, onChange, label }: { on: boolean; onChange(on: boolean): void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className="cs-switch" onClick={() => onChange(!on)}>
      <span />
    </button>
  );
}

function Field({ label, help, children }: { label: string; help?: string | undefined; children: React.ReactNode }) {
  return (
    <label className="cs-field">
      <span className="cs-field-label">{label}</span>
      {children}
      {help ? <span className="cs-help">{help}</span> : null}
    </label>
  );
}

/** A line of text that is taken when the field is left, or Enter is pressed. */
function Line({ value, onCommit, placeholder, mono, label }: { value: string; onCommit(text: string): void; placeholder?: string; mono?: boolean; label?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className={cx("cs-input", mono && "ca-mono")}
      value={text}
      placeholder={placeholder}
      aria-label={label}
      spellCheck={false}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text !== value && onCommit(text)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") setText(value);
      }}
    />
  );
}

function foundText(row: AgentRow): { text: string; tone: "good" | "warn" | "bad" } {
  const { found, agent, state } = row;
  const version = found.version ? ` · ${found.version}` : "";
  if (state === "unknown") return { text: "Not allowed to run yet", tone: "warn" };
  if (state === "ready") return { text: `Ready${version}`, tone: "good" };
  if (state === "limited") {
    return { text: `Terminal only${row.needs ? `: the chat needs ${row.needs.bin}` : agent.acp ? "" : ": it has no chat program set"}${version}`, tone: "warn" };
  }
  if (found.acp) return { text: "Chat only: its terminal program was not found", tone: "warn" };
  return { text: "Not installed", tone: "bad" };
}

function AgentCard({
  row,
  scope,
  onEnabled,
  onChange,
  onRemove,
  onAllow,
}: {
  row: AgentRow;
  scope: Scope;
  onEnabled(on: boolean | null): void;
  onChange(patch: AgentOverride): void;
  onRemove: (() => void) | null;
  onAllow(program: string): void;
}) {
  const [open, setOpen] = useState(false);
  const { agent } = row;
  const state = foundText(row);
  const on = scope === "workspace" ? (row.enabledHere ?? row.enabled) : row.enabled;
  const programs = [...new Set([agent.tui.program, agent.acp?.program].filter((name): name is string => !!name))];
  return (
    <div className={cx("cs-card", !on && "cs-off")}>
      <div className="cs-row">
        <button type="button" className="cs-expand" aria-expanded={open} onClick={() => setOpen(!open)} aria-label={`${agent.label}: its commands`}>
          <span className={cx("ca-chev", open && "on")}>
            <Icon name="chevron" size={11} strokeWidth={2.2} />
          </span>
        </button>
        <div className="cs-row-main">
          <div className="cs-name">
            {agent.label}
            {agent.custom ? <span className="cs-tag">added by you</span> : null}
            {row.original ? <span className="cs-tag">changed</span> : null}
          </div>
          <div className={`cs-state cs-${state.tone}`}>
            <span className="cs-dot" />
            {state.text}
          </div>
        </div>
        {scope === "workspace" && row.enabledHere !== undefined ? (
          <button type="button" className="ca-btn" onClick={() => onEnabled(null)} title="Follow what is set for you">
            Clear
          </button>
        ) : null}
        <Switch on={on} onChange={onEnabled} label={`${agent.label} ${scope === "workspace" ? "in this workspace" : ""}`} />
      </div>
      {open ? (
        <div className="cs-detail">
          {row.found.unknown ? (
            <div className="cs-notice">
              Lume has not been allowed to run this agent's program for the plugin.
              <span className="ca-grow" />
              {programs.map((program) => (
                <button key={program} type="button" className="ca-btn" onClick={() => onAllow(program)}>
                  Allow {program}
                </button>
              ))}
            </div>
          ) : null}
          {row.state === "missing" && row.installTui ? (
            <div className="cs-notice">
              Install it with:
              <code className="ca-mono cs-code">{row.installTui}</code>
            </div>
          ) : null}
          {!row.found.acp && agent.install && !row.found.unknown ? (
            <div className="cs-notice">
              To use it as a chat, install the program that speaks for it:
              <code className="ca-mono cs-code">{agent.install}</code>
            </div>
          ) : null}
          <Field label="In a terminal" help="The agent's own program and what it is always given.">
            <Line
              mono
              value={commandLine(agent.tui)}
              placeholder="claude"
              onCommit={(text) => {
                const command = parseCommand(text);
                if (command && validProgram(command.program)) onChange({ tui: command });
              }}
            />
          </Field>
          <Field label="As a chat" help="The program that speaks the Agent Client Protocol for it. Empty: the agent is offered as a terminal only.">
            <Line
              mono
              value={commandLine(agent.acp)}
              placeholder="none"
              onCommit={(text) => {
                const command = parseCommand(text);
                if (command === null) onChange({ acp: null });
                else if (validProgram(command.program)) onChange({ acp: command });
              }}
            />
          </Field>
          <Field
            label="Going on with a conversation"
            help="What its terminal program is given to continue a conversation, with {session} where the id goes. Empty: switching to the terminal starts a new one."
          >
            <Line mono value={commandLine({ program: "", args: agent.resume }).trim().replace(/^""\s?/, "")} placeholder="--resume {session}" onCommit={(text) => onChange({ resume: parseArgs(text) })} />
          </Field>
          <div className="cs-detail-acts">
            {row.original ? (
              <button type="button" className="ca-btn" onClick={() => onChange({ tui: row.original!.tui, acp: row.original!.acp, resume: row.original!.resume })}>
                Back to how it came
              </button>
            ) : null}
            {onRemove ? (
              <button type="button" className="ca-btn danger" onClick={onRemove}>
                <Icon name="trash" />
                Remove
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Pick<T extends string>({ value, options, onChange, label }: { value: T | ""; options: readonly { value: T | ""; label: string }[]; onChange(value: T | ""): void; label: string }) {
  return (
    <select className="cs-input cs-select" value={value} aria-label={label} onChange={(event) => onChange(event.target.value as T | "")}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

const VIEW_OPTIONS: readonly { value: ViewKind | ""; label: string }[] = [
  { value: "ui", label: "Chat" },
  { value: "terminal", label: "Terminal" },
];

const NO_LISTS: ProfileLists = { models: [], efforts: [], modes: [] };

function ProfileCard({
  profile,
  rows,
  snapshot,
  onChange,
  onRemove,
}: {
  profile: Profile;
  rows: readonly AgentRow[];
  snapshot: SettingsSnapshot;
  onChange(next: Profile): void;
  onRemove(): void;
}) {
  const set = (patch: Partial<Profile>) => {
    const next: Record<string, unknown> = { ...profile, ...patch };
    for (const key of Object.keys(next)) if (next[key] === "" || next[key] === undefined) delete next[key];
    onChange(next as unknown as Profile);
  };
  const row = rows.find((one) => one.agent.id === profile.agent);
  const lists = snapshot.lists[`${profile.agent}|${profile.provider ?? ""}`] ?? NO_LISTS;
  const offered = profile.model === undefined || lists.models.some((model) => model.id === profile.model);
  // What the file holds is shown, and changed in the file.
  const fixed = profile.fromFile === true;
  return (
    <fieldset className="cs-card cs-fieldset" disabled={fixed}>
      {fixed ? (
        <div className="cs-notice">
          <span>
            Written in config.toml as <code className="ca-mono">profiles.{profile.id}</code>, and changed there.
          </span>
        </div>
      ) : null}
      <div className="cs-grid">
        <Field label="Name">
          <Line value={profile.name} onCommit={(name) => name.trim() !== "" && set({ name: name.trim() })} />
        </Field>
        <Field label="Agent">
          <Pick
            label="Agent"
            value={profile.agent}
            options={rows.map((one) => ({ value: one.agent.id, label: one.agent.label }))}
            onChange={(agent) => agent !== "" && onChange({ id: profile.id, name: profile.name, agent, ...(profile.view ? { view: profile.view } : {}), ...(profile.notes ? { notes: profile.notes } : {}) })}
          />
        </Field>
        <Field label="Provider" help="Where the model is run. It chooses only: signing in is the agent's own.">
          <Pick
            label="Provider"
            value={profile.provider ?? ""}
            options={[
              { value: "", label: "The agent's own" },
              ...(row?.providers ?? []).map((id) => ({ value: id, label: snapshot.providers[id]?.name ?? id })),
            ]}
            onChange={(provider) => set({ provider, model: undefined } as unknown as Partial<Profile>)}
          />
        </Field>
        <Field label="Model" help={offered ? (lists.at === undefined ? "Shown once the agent has run in a chat; until then, name it as the agent does." : undefined) : "Not offered when the agent last ran."}>
          {lists.models.length > 0 ? (
            <Pick
              label="Model"
              value={profile.model ?? ""}
              options={[
                { value: "", label: "The agent's own" },
                ...(offered || profile.model === undefined ? [] : [{ value: profile.model, label: profile.model }]),
                ...lists.models.map((model) => ({ value: model.id, label: model.name })),
              ]}
              onChange={(model) => set({ model })}
            />
          ) : (
            <Line mono value={profile.model ?? ""} placeholder="the agent's own" onCommit={(model) => set({ model: model.trim() })} />
          )}
        </Field>
        <Field label="Effort" help={profile.effort && !lists.efforts.includes(profile.effort) ? "This agent has no setting for it: not applied." : undefined}>
          <Pick<Effort>
            label="Effort"
            value={profile.effort ?? ""}
            options={[{ value: "", label: "The agent's own" }, ...(Object.keys(EFFORT_LABELS) as Effort[]).map((effort) => ({ value: effort, label: EFFORT_LABELS[effort] }))]}
            onChange={(effort) => set({ effort: effort === "" ? undefined : effort } as Partial<Profile>)}
          />
        </Field>
        <Field label="Mode" help={profile.mode && !lists.modes.includes(profile.mode) ? "This agent has no setting for it: not applied." : undefined}>
          <Pick<AgentMode>
            label="Mode"
            value={profile.mode ?? ""}
            options={[{ value: "", label: "The agent's own" }, ...AGENT_MODES.map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))]}
            onChange={(mode) => set({ mode: mode === "" ? undefined : mode } as Partial<Profile>)}
          />
        </Field>
        <Field label="Opens as">
          <Pick<ViewKind> label="Opens as" value={profile.view ?? ""} options={[{ value: "", label: "The default" }, ...VIEW_OPTIONS]} onChange={(view) => set({ view: view === "" ? undefined : view } as Partial<Profile>)} />
        </Field>
      </div>
      <Field label="Instructions" help="Given to the agent with the first message of a session, in a chat.">
        <Notes value={profile.notes ?? ""} onCommit={(notes) => set({ notes: notes.trim() })} />
      </Field>
      {fixed ? null : (
        <div className="cs-detail-acts">
          <span className="ca-muted ca-mono">--profile {profile.id}</span>
          <span className="ca-grow" />
          <button type="button" className="ca-btn danger" onClick={onRemove}>
            <Icon name="trash" />
            Remove
          </button>
        </div>
      )}
    </fieldset>
  );
}

/** Several lines of text, taken when the field is left. */
function Notes({ value, onCommit }: { value: string; onCommit(text: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <textarea
      className="cs-input cs-notes"
      value={text}
      rows={3}
      maxLength={NOTES_MAX}
      aria-label="Instructions"
      placeholder="Review for correctness first, then style. Do not edit files."
      onChange={(event) => setText(event.target.value)}
      onBlur={() => text !== value && onCommit(text)}
    />
  );
}

function AddAgent({ taken, onAdd }: { taken: readonly string[]; onAdd(agent: AgentDef): void }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [tui, setTui] = useState("");
  const [acp, setAcp] = useState("");
  const [resume, setResume] = useState("");
  const command = parseCommand(tui);
  const speaks = parseCommand(acp);
  const good = label.trim() !== "" && command !== null && validProgram(command.program) && (speaks === null || validProgram(speaks.program));
  if (!open) {
    return (
      <button type="button" className="ca-btn" onClick={() => setOpen(true)}>
        <Icon name="plus" />
        Add an agent
      </button>
    );
  }
  return (
    <div className="cs-card">
      <div className="cs-grid">
        <Field label="Name">
          <input className="cs-input" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="My agent" autoFocus />
        </Field>
        <Field label="In a terminal" help="Its program, by name alone, and any arguments.">
          <input className="cs-input ca-mono" value={tui} onChange={(event) => setTui(event.target.value)} placeholder="my-agent" spellCheck={false} />
        </Field>
        <Field label="As a chat" help="The command that speaks the Agent Client Protocol; empty for none.">
          <input className="cs-input ca-mono" value={acp} onChange={(event) => setAcp(event.target.value)} placeholder="my-agent acp" spellCheck={false} />
        </Field>
        <Field label="Going on with a conversation">
          <input className="cs-input ca-mono" value={resume} onChange={(event) => setResume(event.target.value)} placeholder="--resume {session}" spellCheck={false} />
        </Field>
      </div>
      <div className="cs-detail-acts">
        <button type="button" className="ca-btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button
          type="button"
          className="ca-btn primary"
          disabled={!good}
          onClick={() => {
            if (!command) return;
            onAdd({ id: slug(label, taken), label: label.trim(), tui: command, acp: speaks, resume: parseArgs(resume), custom: true });
            setOpen(false);
            setLabel("");
            setTui("");
            setAcp("");
            setResume("");
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

export function SettingsView() {
  const view = useView();
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [scope, setScope] = useState<Scope>("user");
  const [problem, setProblem] = useState<string | null>(null);
  const [looking, setLooking] = useState(false);

  const load = useCallback(
    (look: boolean) => {
      setLooking(true);
      view.host.call<SettingsSnapshot>(CALLS.settingsGet, { look }).then(
        (next) => {
          setSnapshot(next);
          setLooking(false);
        },
        (error: unknown) => {
          setProblem(said(error));
          setLooking(false);
        },
      );
    },
    [view],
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

  const { config, agents, workspace, resolved, fileJobs, problems } = snapshot;
  const save = (next: Config) => {
    setSnapshot({ ...snapshot, config: next });
    view.host.call(CALLS.settingsSet, { config: next } as never).catch((error: unknown) => setProblem(said(error)));
  };
  const here = config.workspaces[workspace.key] ?? {};
  const setHere = (patch: { defaults?: Defaults; enabled?: Record<string, boolean>; uses?: Uses }) => save({ ...config, workspaces: { ...config.workspaces, [workspace.key]: { ...here, ...patch } } });
  const defs = agents.map((row) => row.agent);
  const allow = (program: string) => {
    view.host.call<boolean>(CALLS.allow, { program }).then(
      (granted) => {
        if (!granted) setProblem(`${program} was not allowed, so that agent cannot be started.`);
        else load(true);
      },
      (error: unknown) => setProblem(said(error)),
    );
  };

  const defaults: Defaults = scope === "user" ? config.defaults : (here.defaults ?? {});
  const setDefaults = (patch: Partial<Record<keyof Defaults, string>>) => {
    const next: Record<string, string> = { ...(defaults as Record<string, string>) };
    for (const [key, value] of Object.entries(patch)) {
      if (value === "" || value === undefined) delete next[key];
      else next[key] = value;
    }
    if (scope === "user") save({ ...config, defaults: next as Defaults });
    else setHere({ defaults: next as Defaults });
  };
  const inherit = scope === "workspace" ? "As set for you" : "The first agent found";
  // The profile each kind of work uses: the user's, or what this workspace sets over it.
  const uses: Uses = scope === "user" ? config.uses : (here.uses ?? {});
  const setUse = (job: Job, id: string | undefined) => {
    const next: Uses = { ...uses };
    if (id === undefined) delete next[job];
    else next[job] = id;
    if (scope === "user") save({ ...config, uses: next });
    else setHere({ uses: next });
  };
  const resolvedAgent = defs.find((agent) => agent.id === resolved.agent)?.label ?? "none";
  const resolvedProfile = config.profiles.find((profile) => profile.id === resolved.profile)?.name;

  return (
    <div className="cs">
      <div className="cs-page">
        <header className="cs-head">
          <div>
            <h1>Coding agents</h1>
            <p className="ca-muted">Which agents Lume offers, the profiles you start them from, and what a new session uses.</p>
          </div>
          <div className="ca-seg" role="group" aria-label="Whose settings">
            <button type="button" aria-pressed={scope === "user"} onClick={() => setScope("user")}>
              For you
            </button>
            <button type="button" aria-pressed={scope === "workspace"} onClick={() => setScope("workspace")} title={workspace.root ?? workspace.name}>
              This workspace
            </button>
          </div>
        </header>
        {scope === "workspace" ? (
          <p className="cs-scope">
            What is set here holds in <b>{workspace.name}</b>
            {workspace.root ? <span className="ca-mono"> ({workspace.root})</span> : null} alone, over what is set for you. Anything left alone follows yours.
          </p>
        ) : null}
        {problem ? (
          <div className="cs-notice cs-bad" role="alert">
            {problem}
            <span className="ca-grow" />
            <button type="button" className="ca-btn" onClick={() => setProblem(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        <section>
          <h2>Defaults</h2>
          <div className="cs-card">
            <div className="cs-grid">
              <Field label="Default agent" help="Used for a new session.">
                <Pick label="Default agent" value={defaults.agent ?? ""} options={[{ value: "", label: inherit }, ...defs.map((agent) => ({ value: agent.id, label: agent.label }))]} onChange={(agent) => setDefaults({ agent })} />
              </Field>
              <Field label="Open agents as" help="Left alone, the plugin's setting in the settings window decides.">
                <Pick<ViewKind> label="Open agents as" value={defaults.view ?? ""} options={[{ value: "", label: scope === "workspace" ? "As set for you" : "As the settings window says" }, ...VIEW_OPTIONS]} onChange={(next) => setDefaults({ view: next })} />
              </Field>
            </div>
            <div className="cs-resolved">
              A new session in this workspace starts <b>{resolvedProfile ? `the profile ${resolvedProfile} (${resolvedAgent})` : resolvedAgent}</b> as a <b>{resolved.view === "ui" ? "chat" : "terminal"}</b>.
            </div>
          </div>
        </section>

        <section>
          <h2>Jobs</h2>
          <p className="ca-muted cs-lead">The profile each kind of work uses. New sessions fall back to the default agent; the others are off without one.</p>
          <div className="cs-card">
            <div className="cs-grid">
              {JOBS.map((job) => {
                const fromFile = scope === "user" && fileJobs.includes(job);
                // In a workspace: nothing set follows the user's, and off is a choice of its own.
                const value = uses[job] === undefined ? "inherit" : uses[job] === "" ? "off" : `p:${uses[job]}`;
                return (
                  <Field key={job} label={JOB_LABELS[job]} help={fromFile ? "Set in config.toml, and changed there." : undefined}>
                    <select
                      className="cs-input cs-select"
                      aria-label={JOB_LABELS[job]}
                      disabled={fromFile}
                      value={value}
                      onChange={(event) => {
                        const chosen = event.target.value;
                        setUse(job, chosen === "inherit" ? undefined : chosen === "off" ? "" : chosen.slice(2));
                      }}
                    >
                      <option value="inherit">{scope === "workspace" ? "As set for you" : job === "sessions" ? "The default agent" : "Off"}</option>
                      {scope === "workspace" ? <option value="off">{job === "sessions" ? "The default agent" : "Off"}</option> : null}
                      {config.profiles.map((profile) => (
                        <option key={profile.id} value={`p:${profile.id}`}>
                          {profile.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                );
              })}
            </div>
          </div>
        </section>

        <section>
          <div className="cs-h2">
            <h2>Agents</h2>
            <button type="button" className="ca-btn" disabled={looking} onClick={() => load(true)}>
              <Icon name="refresh" />
              {looking ? "Looking…" : "Look again"}
            </button>
          </div>
          {agents.map((row) => (
            <AgentCard
              key={row.agent.id}
              row={row}
              scope={scope}
              onAllow={allow}
              onEnabled={(on) => {
                if (scope === "workspace") {
                  const enabled = { ...(here.enabled ?? {}) };
                  if (on === null) delete enabled[row.agent.id];
                  else enabled[row.agent.id] = on;
                  setHere({ enabled });
                } else if (row.agent.custom) {
                  // An agent the user added is on while it is there.
                  if (on === false) save({ ...config, custom: config.custom.filter((agent) => agent.id !== row.agent.id) });
                } else {
                  save({ ...config, agents: { ...config.agents, [row.agent.id]: { ...config.agents[row.agent.id], enabled: on !== false } } });
                }
              }}
              onChange={(patch) => {
                if (row.agent.custom) {
                  save({ ...config, custom: config.custom.map((agent) => (agent.id === row.agent.id ? { ...agent, ...patch, acp: patch.acp === undefined ? agent.acp : patch.acp } : agent)) });
                } else {
                  save({ ...config, agents: { ...config.agents, [row.agent.id]: { ...config.agents[row.agent.id], ...patch } } });
                }
              }}
              onRemove={row.agent.custom ? () => save({ ...config, custom: config.custom.filter((agent) => agent.id !== row.agent.id) }) : null}
            />
          ))}
          {scope === "user" ? (
            <AddAgent
              taken={defs.map((agent) => agent.id)}
              onAdd={(agent) => {
                save({ ...config, custom: [...config.custom, agent] });
                for (const program of new Set([agent.tui.program, agent.acp?.program].filter((name): name is string => !!name))) allow(program);
              }}
            />
          ) : null}
        </section>

        <section>
          <div className="cs-h2">
            <h2>Profiles</h2>
            <button
              type="button"
              className="ca-btn"
              onClick={() => {
                const first = defs[0];
                if (!first) return;
                const name = `Profile ${config.profiles.length + 1}`;
                save({ ...config, profiles: [...config.profiles, { id: slug(name, config.profiles.map((profile) => profile.id)), name, agent: resolved.agent ?? first.id }] });
              }}
            >
              <Icon name="plus" />
              New profile
            </button>
          </div>
          <p className="ca-muted cs-lead">
            A profile is an agent with a provider, a model, an effort, a mode and instructions, under a name. What an agent has no setting for is not applied, and the session says so. Read-only is the agent's promise, not a lock.
          </p>
          {problems.length > 0 ? (
            <div className="cs-notice cs-bad" role="alert">
              <span>
                In config.toml:
                {problems.map((line) => (
                  <span key={line} className="cs-problem ca-mono">
                    {line}
                  </span>
                ))}
              </span>
            </div>
          ) : null}
          {config.profiles.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              rows={agents}
              snapshot={snapshot}
              onChange={(next) => save({ ...config, profiles: config.profiles.map((one) => (one.id === profile.id ? next : one)) })}
              onRemove={() => save({ ...config, profiles: config.profiles.filter((one) => one.id !== profile.id) })}
            />
          ))}
          {config.profiles.length === 0 ? <div className="cs-empty ca-muted">No profiles yet.</div> : null}
        </section>
      </div>
    </div>
  );
}
