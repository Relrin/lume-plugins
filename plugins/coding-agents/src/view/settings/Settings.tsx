/**
 * The agents on this machine, the profiles and the defaults. Each can be set for the
 * user, and the defaults and which agents are on also for the workspace in use alone,
 * over the user's.
 */

import { useHostEvent, useView } from "@lume/plugin-kit";
import { useCallback, useEffect, useState } from "react";

import { commandLine, parseArgs, parseCommand, validProgram } from "../../host/agents.ts";
import {
  type AgentDef,
  type AgentOverride,
  type AgentRow,
  CALLS,
  type Config,
  type Defaults,
  EVENTS,
  type Profile,
  type SettingsSnapshot,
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

function Field({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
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
  const { found, agent } = row;
  if (found.unknown) return { text: "Not allowed to run yet", tone: "warn" };
  if (found.acp && found.tui) return { text: "Found", tone: "good" };
  if (found.acp) return { text: "Chat only: its terminal program was not found", tone: "warn" };
  if (found.tui) return { text: agent.acp ? "Terminal only: the program that speaks for it was not found" : "Terminal only", tone: "warn" };
  return { text: "Not found on this machine", tone: "bad" };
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

function ProfileCard({ profile, agents, onChange, onRemove }: { profile: Profile; agents: readonly AgentDef[]; onChange(next: Profile): void; onRemove(): void }) {
  const set = (patch: Partial<Profile>) => {
    const next: Record<string, unknown> = { ...profile, ...patch };
    for (const key of Object.keys(next)) if (next[key] === "" || next[key] === undefined) delete next[key];
    onChange(next as unknown as Profile);
  };
  return (
    <div className="cs-card">
      <div className="cs-grid">
        <Field label="Name">
          <Line value={profile.name} onCommit={(name) => name.trim() !== "" && set({ name: name.trim() })} />
        </Field>
        <Field label="Agent">
          <Pick label="Agent" value={profile.agent} options={agents.map((agent) => ({ value: agent.id, label: agent.label }))} onChange={(agent) => agent !== "" && set({ agent })} />
        </Field>
        <Field label="Model" help="As the agent names it; left empty, the agent's own choice.">
          <Line mono value={profile.model ?? ""} placeholder="the agent's own" onCommit={(model) => set({ model: model.trim() })} />
        </Field>
        <Field label="Mode" help="As the agent names it, such as plan.">
          <Line mono value={profile.mode ?? ""} placeholder="the agent's own" onCommit={(mode) => set({ mode: mode.trim() })} />
        </Field>
        <Field label="Opens as">
          <Pick<ViewKind> label="Opens as" value={profile.view ?? ""} options={[{ value: "", label: "The default" }, ...VIEW_OPTIONS]} onChange={(view) => set({ view: view === "" ? undefined : view } as Partial<Profile>)} />
        </Field>
        <Field label="When to use it">
          <Line value={profile.notes ?? ""} placeholder="Reviewing a diff, planning, …" onCommit={(notes) => set({ notes: notes.trim() })} />
        </Field>
      </div>
      <div className="cs-detail-acts">
        <button type="button" className="ca-btn danger" onClick={onRemove}>
          <Icon name="trash" />
          Remove
        </button>
      </div>
    </div>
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

  const { config, agents, workspace, resolved } = snapshot;
  const save = (next: Config) => {
    setSnapshot({ ...snapshot, config: next });
    view.host.call(CALLS.settingsSet, { config: next } as never).catch((error: unknown) => setProblem(said(error)));
  };
  const here = config.workspaces[workspace.key] ?? {};
  const setHere = (patch: { defaults?: Defaults; enabled?: Record<string, boolean> }) => save({ ...config, workspaces: { ...config.workspaces, [workspace.key]: { ...here, ...patch } } });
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
              <Field label="Default profile" help="A profile decides the agent, and wins over the default agent.">
                <Pick label="Default profile" value={defaults.profile ?? ""} options={[{ value: "", label: scope === "workspace" ? "As set for you" : "None" }, ...config.profiles.map((profile) => ({ value: profile.id, label: profile.name }))]} onChange={(profile) => setDefaults({ profile })} />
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
          <p className="ca-muted cs-lead">A profile is an agent with a model, a mode and a way of showing it, under a name. Profiles are yours everywhere; a workspace chooses which is its default.</p>
          {config.profiles.map((profile) => (
            <ProfileCard
              key={profile.id}
              profile={profile}
              agents={defs}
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
