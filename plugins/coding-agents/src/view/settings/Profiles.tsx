/**
 * The profiles: each a row that opens to its editor, one at a time. What is typed is a
 * draft until it is saved; a profile written in config.toml is shown and not changed.
 */

import { Tabs, TextArea } from "@lume/plugin-kit";
import { useEffect, useRef, useState } from "react";

import {
  AGENT_MODES,
  type AgentMode,
  type Effort,
  EFFORT_LABELS,
  EFFORTS,
  type Job,
  JOB_LABELS,
  JOBS,
  MODE_LABELS,
  NOTES_MAX,
  type Profile,
  type ProfileLists,
  type Uses,
  type ViewKind,
} from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { AgentMark, EffortBars, ProviderMark } from "./brand.tsx";
import { cliOf, EFFORT_NOTES, jobsUsing, nameProblem, notApplied, slugOf, textOf, tomlOf, withJobs, withoutProfile } from "./model.ts";
import { Chevron, IconButton, type Page, Pick, Reveal, Section } from "./parts.tsx";

/** A profile as it is being written. */
export interface Draft {
  /** The profile it is a draft of; null for one that is new. */
  readonly id: string | null;
  readonly name: string;
  readonly agent: string;
  readonly provider?: string | undefined;
  readonly model?: string | undefined;
  readonly effort?: Effort | undefined;
  readonly mode?: AgentMode | undefined;
  readonly view?: ViewKind | undefined;
  readonly notes: string;
  /** The jobs it is to be used for once saved. */
  readonly jobs: readonly Job[];
}

/** What stands for a new profile's row until it has an id. */
export const NEW = "\u0000new";

export function draftOf(profile: Profile, uses: Uses): Draft {
  return {
    id: profile.id,
    name: profile.name,
    agent: profile.agent,
    provider: profile.provider,
    model: profile.model,
    effort: profile.effort,
    mode: profile.mode,
    view: profile.view,
    notes: profile.notes ?? "",
    jobs: jobsUsing(uses, profile.id),
  };
}

function profileOf(draft: Draft, id: string): Profile {
  const notes = draft.notes.trim();
  return {
    id,
    name: draft.name.trim().slice(0, 60),
    agent: draft.agent,
    ...(draft.provider ? { provider: draft.provider } : {}),
    ...(draft.model ? { model: draft.model } : {}),
    ...(draft.effort ? { effort: draft.effort } : {}),
    ...(draft.mode ? { mode: draft.mode } : {}),
    ...(draft.view ? { view: draft.view } : {}),
    ...(notes !== "" ? { notes: notes.slice(0, NOTES_MAX) } : {}),
  };
}

const NO_LISTS: ProfileLists = { models: [], efforts: [], modes: [] };

/** A choice among a few, one of which may be on; pressing the one that is on lets go of it. */
function Pills<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T | undefined;
  options: readonly { readonly value: T; readonly content: React.ReactNode }[];
  onChange(value: T | undefined): void;
  disabled?: boolean;
}) {
  return (
    <div className="cs-pills" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          className="cs-pill"
          aria-checked={option.value === value}
          disabled={disabled}
          onClick={() => onChange(option.value === value ? undefined : option.value)}
        >
          {option.content}
        </button>
      ))}
    </div>
  );
}

function Editor({
  page,
  draft,
  fixed,
  setDraft,
  onSave,
  onDelete,
  onClose,
}: {
  page: Page;
  draft: Draft;
  /** Written in config.toml: shown, and changed there. */
  fixed: boolean;
  setDraft(next: Draft): void;
  onSave(): string | null;
  onDelete(): void;
  onClose(): void;
}) {
  const { snapshot, config, scope } = page;
  const [problem, setProblem] = useState<string | null>(null);
  const [tab, setTab] = useState<"cli" | "toml">("cli");
  const name = useRef<HTMLInputElement>(null);
  // A new profile starts in its name.
  useEffect(() => {
    if (draft.id === null) name.current?.focus();
  }, [draft.id]);

  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const save = () => setProblem(onSave());
  const row = snapshot.agents.find((one) => one.agent.id === draft.agent);
  const agentName = row?.agent.label ?? draft.agent;
  const lists = snapshot.lists[`${draft.agent}|${draft.provider ?? ""}`] ?? NO_LISTS;
  const offered = draft.model === undefined || lists.models.some((model) => model.id === draft.model);
  const skipped = notApplied(draft, row ? lists : undefined);
  const level = draft.effort ? EFFORTS.indexOf(draft.effort) : -1;
  const agents = snapshot.agents.filter((one) => one.state !== "missing" || one.agent.id === draft.agent);
  const providers = row?.providers ?? [];
  const taken = config.profiles.map((one) => one.id);
  const shownAs = profileOf(draft, draft.id ?? slugOf(draft.name, taken));
  const run = tab === "cli" ? cliOf(shownAs) : tomlOf(page.install, shownAs);
  const fileJobs = scope === "user" ? snapshot.fileJobs : [];

  return (
    <fieldset className="cs-ed" disabled={fixed}>
      {fixed ? (
        <div className="cs-note full">
          <span>
            Written in config.toml as <code className="ca-mono">profiles.{draft.id}</code>, and changed there.
          </span>
        </div>
      ) : null}
      <label>Name</label>
      <div>
        <input
          ref={name}
          className={cx("cs-inp name", problem && "bad")}
          value={draft.name}
          maxLength={60}
          placeholder="Code review, Quick fix, Overnight refactor…"
          aria-label="Profile name"
          aria-invalid={problem !== null}
          onChange={(event) => {
            set({ name: event.target.value });
            if (problem) setProblem(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") save();
            if (event.key === "Escape") onClose();
          }}
        />
        {problem ? (
          <div className="cs-err" role="alert">
            {problem}
          </div>
        ) : null}
      </div>

      <label>Agent</label>
      <Pills
        label="Agent"
        value={draft.agent}
        onChange={(agent) => agent && agent !== draft.agent && set({ agent, provider: undefined, model: undefined })}
        options={agents.map((one) => ({
          value: one.agent.id,
          content: (
            <>
              <AgentMark id={one.agent.id} label={one.agent.label} size="sm" />
              {one.agent.label}
              {one.state === "limited" ? <small>terminal</small> : one.state === "missing" ? <small>not installed</small> : null}
            </>
          ),
        }))}
      />

      {providers.length > 0 ? (
        <>
          <label>Provider</label>
          <div>
            <Pills
              label="Provider"
              value={draft.provider}
              onChange={(provider) => set({ provider, model: undefined })}
              options={providers.map((id) => {
                const known = snapshot.providers[id]?.name ?? id;
                return {
                  value: id,
                  content: (
                    <>
                      <ProviderMark id={id} name={known} />
                      {known}
                    </>
                  ),
                };
              })}
            />
            <div className="cs-help">Where the model is run. It chooses only: signing in is the agent's own. None chosen: the agent's own.</div>
          </div>
        </>
      ) : null}

      <label>Model</label>
      <div>
        {lists.models.length > 0 ? (
          <Pick
            label="Model"
            width={260}
            value={draft.model ?? ""}
            onChange={(model) => set({ model: model === "" ? undefined : model })}
            options={[
              { value: "", label: "The agent's own" },
              ...(offered || draft.model === undefined ? [] : [{ value: draft.model, label: draft.model }]),
              ...lists.models.map((model) => ({ value: model.id, label: model.name })),
            ]}
          />
        ) : (
          <input
            className="cs-inp ca-mono model"
            value={draft.model ?? ""}
            placeholder="the agent's own"
            aria-label="Model"
            spellCheck={false}
            onChange={(event) => set({ model: event.target.value.trim() === "" ? undefined : event.target.value.trim() })}
          />
        )}
        {!offered ? (
          <div className="cs-flag">Not offered last time {agentName} ran. It is kept as written.</div>
        ) : lists.models.length === 0 ? (
          <div className="cs-help">The models are listed once {agentName} has run in a chat; until then, name one as the agent does.</div>
        ) : null}
      </div>

      <label className="top">Effort</label>
      <div>
        <div
          className="cs-effort"
          role="radiogroup"
          aria-label="Effort"
          ref={(element) => void element?.style.setProperty("--at", String(Math.max(level, 0)))}
        >
          <span className={cx("hl", level < 0 && "none")} />
          {EFFORTS.map((effort, index) => (
            <button key={effort} type="button" role="radio" aria-checked={draft.effort === effort} onClick={() => set({ effort: draft.effort === effort ? undefined : effort })}>
              <EffortBars level={index + 1} />
              {EFFORT_LABELS[effort]}
            </button>
          ))}
        </div>
        <div className="cs-effnote">
          {draft.effort ? EFFORT_NOTES[draft.effort] : "None chosen: the agent's own."}
          {skipped.effort ? <span className="cs-flag inline"> Not applied by {agentName}.</span> : null}
        </div>
      </div>

      <label>Mode</label>
      <div>
        <Pills label="Mode" value={draft.mode} onChange={(mode) => set({ mode })} options={AGENT_MODES.map((mode) => ({ value: mode, content: MODE_LABELS[mode] }))} />
        {skipped.mode ? <div className="cs-flag">Not applied by {agentName}.</div> : null}
      </div>

      <label>Opens as</label>
      <div>
        <Pick
          label="Opens as"
          width={200}
          value={draft.view ?? ""}
          onChange={(view) => set({ view: view === "" ? undefined : (view as ViewKind) })}
          options={[
            { value: "", label: "As new sessions do" },
            { value: "ui", label: "In a chat view" },
            { value: "terminal", label: "In a terminal" },
          ]}
        />
      </div>

      <label className="top">Instructions</label>
      <TextArea
        className="cs-notes"
        value={draft.notes}
        rows={3}
        maxLength={NOTES_MAX}
        aria-label="Instructions"
        placeholder="Optional. Added to the first message of a session, e.g. “Focus on security and missing tests.”"
        onChange={(event) => set({ notes: event.target.value })}
      />

      <label>Use it for</label>
      <div className="cs-chks">
        {JOBS.map((job) => {
          const on = draft.jobs.includes(job);
          return (
            <button
              key={job}
              type="button"
              role="checkbox"
              className="cs-chk"
              aria-checked={on}
              disabled={fileJobs.includes(job)}
              title={fileJobs.includes(job) ? "Set in config.toml, and changed there" : undefined}
              onClick={() => set({ jobs: on ? draft.jobs.filter((one) => one !== job) : [...draft.jobs, job] })}
            >
              {JOB_LABELS[job]}
            </button>
          );
        })}
      </div>

      <label className="top">Run it outside</label>
      <div className="cs-run">
        <div className="rh">
          <Tabs
            label="Where it is run from"
            value={tab}
            onChange={setTab}
            tabs={[
              { id: "cli", label: "Command line" },
              { id: "toml", label: "config.toml" },
            ]}
          />
          <span className="ca-grow" />
          <IconButton icon="copy" small label="Copy" onClick={() => page.copy(textOf(run).replace(/^#.*\n/, ""))} />
        </div>
        <pre>
          {run.map((token, index) => (
            <span key={index} className={token.kind}>
              {token.text}
            </span>
          ))}
        </pre>
      </div>
      {fixed ? null : (
        <div className="cs-edft">
          {draft.id !== null ? (
            <button type="button" className="ca-btn ghost sm danger" onClick={onDelete}>
              Delete profile
            </button>
          ) : null}
          <span className="ca-grow" />
          <button type="button" className="ca-btn ghost sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="ca-btn primary sm" onClick={save}>
            {draft.id === null ? "Create profile" : "Save"}
          </button>
        </div>
      )}
    </fieldset>
  );
}

export function Profiles({
  page,
  draft,
  setDraft,
  flashed,
  onFlash,
}: {
  page: Page;
  /** The one profile being written, if any. */
  draft: Draft | null;
  setDraft(next: Draft | null): void;
  /** The profile whose row was just saved. */
  flashed: string | null;
  onFlash(id: string): void;
}) {
  const { snapshot, config, scope, here } = page;
  const workspace = scope === "workspace";
  const uses: Uses = workspace ? (here.uses ?? {}) : config.uses;
  const shown: Uses = workspace ? { ...config.uses, ...(here.uses ?? {}) } : config.uses;
  const first = snapshot.agents.find((row) => row.state === "ready") ?? snapshot.agents.find((row) => row.state !== "missing") ?? snapshot.agents[0];

  const save = (): string | null => {
    if (draft === null) return null;
    const problem = nameProblem(draft.name, config.profiles, draft.id);
    if (problem) return problem;
    const id = draft.id ?? slugOf(draft.name, config.profiles.map((one) => one.id));
    const profile = profileOf(draft, id);
    const profiles = draft.id === null ? [...config.profiles, profile] : config.profiles.map((one) => (one.id === id ? profile : one));
    const next = withJobs(uses, id, draft.jobs, workspace ? [] : snapshot.fileJobs);
    page.save(
      workspace
        ? { ...config, profiles, workspaces: { ...config.workspaces, [snapshot.workspace.key]: { ...here, uses: next } } }
        : { ...config, profiles, uses: next },
    );
    page.say(draft.id === null ? `Created “${profile.name}” · run it with --profile ${id}` : `Saved “${profile.name}”`);
    onFlash(id);
    setDraft(null);
    return null;
  };
  const remove = (profile: Profile) => {
    const before = config;
    setDraft(null);
    page.save(withoutProfile(config, profile.id));
    page.say(`Deleted “${profile.name}”`, () => page.save(before));
  };

  const rowOf = (key: string, profile: Profile | null) => {
    const open = draft !== null && (draft.id ?? NEW) === key;
    const of = open && draft ? draft : profile ? draftOf(profile, uses) : null;
    if (of === null) return null;
    const agent = snapshot.agents.find((one) => one.agent.id === of.agent);
    const provider = of.provider ? snapshot.providers[of.provider] : undefined;
    const lists = snapshot.lists[`${of.agent}|${of.provider ?? ""}`];
    const model = of.model ? (lists?.models.find((one) => one.id === of.model)?.name ?? of.model) : undefined;
    const parts = [
      model,
      of.effort ? (
        <>
          <EffortBars level={EFFORTS.indexOf(of.effort) + 1} />
          {EFFORT_LABELS[of.effort]}
        </>
      ) : undefined,
      of.mode ? MODE_LABELS[of.mode] : undefined,
      provider?.name,
    ].filter((part) => part !== undefined);
    const usedBy = profile ? jobsUsing(shown, profile.id) : [];
    return (
      <div key={key} className={cx("cs-pitem", open && "open", flashed === key && "flash")}>
        <button
          type="button"
          className="cs-prow"
          aria-expanded={open}
          onClick={() => setDraft(open ? null : profile ? draftOf(profile, uses) : null)}
        >
          <Chevron open={open} />
          <span className="cs-stack">
            <AgentMark id={of.agent} label={agent?.agent.label ?? of.agent} />
            {of.provider ? <ProviderMark id={of.provider} name={provider?.name ?? of.provider} /> : null}
          </span>
          <span className="nm">
            <b>
              {of.name.trim() || "New profile"}
              {profile ? <code>{profile.id}</code> : null}
              {profile?.fromFile ? <span className="cs-tag">config.toml</span> : null}
            </b>
            {profile === null ? (
              <span className="meta">Not saved yet</span>
            ) : (
              <span className="meta">
                {parts.length === 0 ? (agent?.agent.label ?? of.agent) : null}
                {parts.map((part, index) => (
                  <span key={index} className="part">
                    {index > 0 ? <span className="d">·</span> : null}
                    {part}
                  </span>
                ))}
              </span>
            )}
          </span>
          <span className="usedby">
            {usedBy.map((job) => (
              <span key={job} className="cs-badge">
                {JOB_LABELS[job]}
              </span>
            ))}
          </span>
        </button>
        <Reveal open={open}>
          {draft ? (
            <Editor
              page={page}
              draft={draft}
              fixed={profile?.fromFile === true}
              setDraft={setDraft}
              onSave={save}
              onDelete={() => profile && remove(profile)}
              onClose={() => setDraft(null)}
            />
          ) : null}
        </Reveal>
      </div>
    );
  };

  return (
    <>
      <Section title="Profiles" count={config.profiles.length}>
        {first ? (
          <button
            type="button"
            className="ca-btn ghost sm"
            disabled={draft !== null && draft.id === null}
            onClick={() => setDraft({ id: null, name: "", agent: first.agent.id, notes: "", jobs: [] })}
          >
            <Icon name="plus" />
            New profile
          </button>
        ) : null}
      </Section>
      <p className="cs-lead">
        A profile is a named recipe: agent, provider, model, effort and mode. Pick one per job below, or run it from outside Lume.
        {workspace ? " Profiles are yours in every workspace; what a workspace chooses is which of them its jobs use." : ""}
      </p>
      {snapshot.problems.length > 0 ? (
        <div className="cs-note bad" role="alert">
          <span>
            In config.toml:
            {snapshot.problems.map((line) => (
              <span key={line} className="line ca-mono">
                {line}
              </span>
            ))}
          </span>
        </div>
      ) : null}
      {config.profiles.length === 0 && draft === null ? (
        <div className="cs-card cs-empty">No profiles yet. A new session uses the default agent as it comes.</div>
      ) : (
        <div className="cs-card">
          {config.profiles.map((profile) => rowOf(profile.id, profile))}
          {draft !== null && draft.id === null ? rowOf(NEW, null) : null}
        </div>
      )}
    </>
  );
}
