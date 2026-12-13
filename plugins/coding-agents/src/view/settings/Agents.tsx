/**
 * The agents, grouped by what can be done with them: ready, found as a terminal only,
 * not looked for, and not installed. Each opens to its own set-up: the commands it is
 * run with, what it is given to go on with a conversation, and its variables.
 */

import { Switch } from "@lume/plugin-kit";
import { useEffect, useState } from "react";

import { commandLine, parseArgs } from "../../host/agents.ts";
import type { AgentDef, AgentOverride, AgentRow, Command } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { AgentMark } from "./brand.tsx";
import { agentIds, ENV_MAX, ENV_VALUE_MAX, envOf, envProblem, groupsOf, outcomeOf, readCommand, resumeLine, slugOf } from "./model.ts";
import { Chevron, IconButton, type Page, Reveal, Section } from "./parts.tsx";

/** A command on one line, kept when the field is left: a mistake is said under it. */
function CommandField({
  label,
  help,
  value,
  optional,
  placeholder,
  onCommit,
}: {
  label: string;
  help: string;
  value: Command | null;
  optional: boolean;
  placeholder: string;
  onCommit(command: Command | null): void;
}) {
  const shown = commandLine(value);
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    setText(shown);
    setProblem(null);
  }, [shown]);
  const commit = () => {
    if (text.trim() === shown) return setProblem(null);
    const read = readCommand(text, optional);
    setProblem(read.problem);
    if (read.problem === null) onCommit(read.command);
  };
  return (
    <>
      <label>{label}</label>
      <div>
        <input
          className={cx("cs-inp ca-mono", problem && "bad")}
          value={text}
          placeholder={placeholder}
          aria-label={label}
          aria-invalid={problem !== null}
          spellCheck={false}
          onChange={(event) => setText(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              setText(shown);
              setProblem(null);
            }
          }}
        />
        {problem ? (
          <div className="cs-err" role="alert">
            {problem}
          </div>
        ) : (
          <div className="cs-help">{help}</div>
        )}
      </div>
    </>
  );
}

/** A line of text kept when the field is left. */
function LineField({ label, help, value, placeholder, onCommit }: { label: string; help: string; value: string; placeholder: string; onCommit(text: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <>
      <label>{label}</label>
      <div>
        <input
          className="cs-inp ca-mono"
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
        <div className="cs-help">{help}</div>
      </div>
    </>
  );
}

/** The variables an agent is started with, as rows of a name and a value. */
function EnvEditor({ env, onCommit }: { env: Readonly<Record<string, string>>; onCommit(env: Record<string, string>): void }) {
  const held = JSON.stringify(env);
  const [rows, setRows] = useState<[string, string][]>(Object.entries(env));
  useEffect(() => setRows(Object.entries(JSON.parse(held) as Record<string, string>)), [held]);
  const problems = rows.map(([name], index) =>
    envProblem(
      name,
      rows.filter((_, other) => other < index).map(([other]) => other),
    ),
  );
  // Kept once every row is good: half a name is not a variable.
  const commit = (next: [string, string][]) => {
    const good = next.every(([name], index) => envProblem(name, next.filter((_, other) => other < index).map(([other]) => other)) === null);
    if (good && JSON.stringify(envOf(next)) !== held) onCommit(envOf(next));
  };
  const change = (index: number, at: 0 | 1, text: string) => setRows(rows.map((row, other) => (other === index ? (at === 0 ? [text, row[1]] : [row[0], text]) : row)));
  return (
    <>
      <label className="top">Variables</label>
      <div className="cs-env">
        {rows.map(([name, value], index) => (
          <div key={index} className="cs-env-row">
            <input
              className={cx("cs-inp ca-mono", problems[index] && "bad")}
              value={name}
              placeholder="NAME"
              aria-label="Variable name"
              aria-invalid={problems[index] !== null}
              spellCheck={false}
              onChange={(event) => change(index, 0, event.target.value)}
              onBlur={() => commit(rows)}
            />
            <input
              className="cs-inp ca-mono"
              value={value}
              placeholder="value"
              aria-label={`Value of ${name || "the variable"}`}
              maxLength={ENV_VALUE_MAX}
              spellCheck={false}
              onChange={(event) => change(index, 1, event.target.value)}
              onBlur={() => commit(rows)}
            />
            <IconButton
              icon="x"
              small
              label={`Remove ${name || "the variable"}`}
              onClick={() => {
                const next = rows.filter((_, other) => other !== index);
                setRows(next);
                commit(next);
              }}
            />
            {problems[index] ? (
              <div className="cs-err" role="alert">
                {problems[index]}
              </div>
            ) : null}
          </div>
        ))}
        <div className="cs-env-foot">
          <button type="button" className="ca-btn ghost sm" disabled={rows.length >= ENV_MAX} onClick={() => setRows([...rows, ["", ""]])}>
            <Icon name="plus" />
            Add a variable
          </button>
          <span className="cs-help">Given to the agent when it starts. Stored as plain text. Not for secrets.</span>
        </div>
      </div>
    </>
  );
}

/** An agent's own set-up, under its row. */
function AgentSetup({ row, page, onChange, onRemove }: { row: AgentRow; page: Page; onChange(patch: AgentOverride): void; onRemove: (() => void) | null }) {
  const { agent } = row;
  const programs = [...new Set([agent.tui.program, agent.acp?.program].filter((name): name is string => !!name))];
  return (
    <div className="cs-setup">
      {row.found.unknown ? (
        <div className="cs-note full">
          <span>Lume has not been allowed to run this agent's program for the plugin, so it was not looked for.</span>
          <span className="ca-grow" />
          {programs.map((program) => (
            <button key={program} type="button" className="ca-btn sm" onClick={() => page.allow(program)}>
              Allow {program}
            </button>
          ))}
        </div>
      ) : null}
      <CommandField
        label="In a terminal"
        help="The agent's own program, by name alone, and what it is always given."
        value={agent.tui}
        optional={false}
        placeholder="claude"
        onCommit={(command) => command && onChange({ tui: command })}
      />
      <CommandField
        label="As a chat"
        help="The program that speaks the Agent Client Protocol for it. Empty: the agent is offered as a terminal only."
        value={agent.acp}
        optional
        placeholder="none"
        onCommit={(command) => onChange({ acp: command })}
      />
      <LineField
        label="Going on"
        help="What its terminal program is given to continue a conversation, with {session} where the id goes. Empty: switching to the terminal starts a new one."
        value={resumeLine(agent.resume)}
        placeholder="--resume {session}"
        onCommit={(text) => onChange({ resume: parseArgs(text) })}
      />
      <EnvEditor env={agent.env ?? {}} onCommit={(env) => onChange({ env })} />
      {row.original || onRemove ? (
        <div className="cs-edft">
          {row.original ? (
            <button
              type="button"
              className="ca-btn ghost sm"
              onClick={() => {
                const { original } = row;
                if (original) onChange({ tui: original.tui, acp: original.acp, resume: original.resume, env: original.env ?? {} });
              }}
            >
              Back to how it came
            </button>
          ) : null}
          <span className="ca-grow" />
          {onRemove ? (
            <button type="button" className="ca-btn ghost sm danger" onClick={onRemove}>
              <Icon name="trash" />
              Remove
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** A new agent of the user's own. */
function AddAgent({ page }: { page: Page }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [tui, setTui] = useState("");
  const [acp, setAcp] = useState("");
  const [resume, setResume] = useState("");
  const [tried, setTried] = useState(false);
  const command = readCommand(tui, false);
  const speaks = readCommand(acp, true);
  const named = label.trim() !== "";
  const shut = () => {
    setOpen(false);
    setTried(false);
    setLabel("");
    setTui("");
    setAcp("");
    setResume("");
  };
  const add = () => {
    setTried(true);
    if (!named || command.command === null || speaks.problem !== null) return;
    const agent: AgentDef = {
      id: slugOf(label, agentIds(page.config), "agent"),
      label: label.trim().slice(0, 60),
      tui: command.command,
      acp: speaks.command,
      resume: parseArgs(resume),
      custom: true,
    };
    page.save({ ...page.config, custom: [...page.config.custom, agent] });
    for (const program of new Set([agent.tui.program, agent.acp?.program].filter((name): name is string => !!name))) page.allow(program);
    page.say(`Added “${agent.label}”`);
    shut();
  };
  return (
    <div className="cs-add">
      {open ? null : (
        <button type="button" className="ca-btn ghost sm" onClick={() => setOpen(true)}>
          <Icon name="plus" />
          Add an agent
        </button>
      )}
      <Reveal open={open}>
        <div className="cs-card cs-setup own">
          <label>Name</label>
          <div>
            <input className={cx("cs-inp", tried && !named && "bad")} value={label} placeholder="My agent" aria-label="Name" onChange={(event) => setLabel(event.target.value)} />
            {tried && !named ? (
              <div className="cs-err" role="alert">
                Give the agent a name
              </div>
            ) : null}
          </div>
          <label>In a terminal</label>
          <div>
            <input className={cx("cs-inp ca-mono", tried && command.problem && "bad")} value={tui} placeholder="my-agent" aria-label="In a terminal" spellCheck={false} onChange={(event) => setTui(event.target.value)} />
            {tried && command.problem ? (
              <div className="cs-err" role="alert">
                {command.problem}
              </div>
            ) : (
              <div className="cs-help">Its program, by name alone, and any arguments.</div>
            )}
          </div>
          <label>As a chat</label>
          <div>
            <input className={cx("cs-inp ca-mono", tried && speaks.problem && "bad")} value={acp} placeholder="my-agent acp" aria-label="As a chat" spellCheck={false} onChange={(event) => setAcp(event.target.value)} />
            {tried && speaks.problem ? (
              <div className="cs-err" role="alert">
                {speaks.problem}
              </div>
            ) : (
              <div className="cs-help">The command that speaks the Agent Client Protocol; empty for none.</div>
            )}
          </div>
          <label>Going on</label>
          <div>
            <input className="cs-inp ca-mono" value={resume} placeholder="--resume {session}" aria-label="Going on with a conversation" spellCheck={false} onChange={(event) => setResume(event.target.value)} />
          </div>
          <div className="cs-edft">
            <span className="ca-grow" />
            <button type="button" className="ca-btn ghost sm" onClick={shut}>
              Cancel
            </button>
            <button type="button" className="ca-btn primary sm" onClick={add}>
              Add agent
            </button>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

export function Agents({ page, looking, onLook }: { page: Page; looking: boolean; onLook(): void }) {
  const { snapshot, scope, config, here } = page;
  const workspace = scope === "workspace";
  const groups = groupsOf(snapshot.agents);
  const found = outcomeOf(snapshot, scope);
  const usual = found.profile === null ? found.agent?.agent.id : undefined;
  const [open, setOpen] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  const change = (row: AgentRow, patch: AgentOverride) => {
    const id = row.agent.id;
    if (row.agent.custom) {
      page.save({ ...config, custom: config.custom.map((agent) => (agent.id === id ? { ...agent, ...patch, acp: patch.acp === undefined ? agent.acp : patch.acp } : agent)) });
    } else {
      page.save({ ...config, agents: { ...config.agents, [id]: { ...config.agents[id], ...patch } } });
    }
  };
  const remove = (row: AgentRow) => {
    const before = config;
    page.save({ ...config, custom: config.custom.filter((agent) => agent.id !== row.agent.id) });
    page.say(`Removed “${row.agent.label}”`, () => page.save(before));
  };
  const turn = (row: AgentRow, on: boolean | null) => {
    const id = row.agent.id;
    if (workspace) {
      const enabled = { ...(here.enabled ?? {}) };
      if (on === null) delete enabled[id];
      else enabled[id] = on;
      page.setHere({ enabled });
    } else {
      page.save({ ...config, agents: { ...config.agents, [id]: { ...config.agents[id], enabled: on !== false } } });
    }
  };

  const setup = (row: AgentRow) => (
    <Reveal open={open === row.agent.id}>
      <AgentSetup row={row} page={page} onChange={(patch) => change(row, patch)} onRemove={row.agent.custom && !workspace ? () => remove(row) : null} />
    </Reveal>
  );

  const rowOf = (row: AgentRow) => {
    const { agent } = row;
    const on = workspace ? (row.enabledHere ?? row.enabled) : row.enabled;
    const install = row.needs?.install;
    return (
      <div key={agent.id} className="cs-item">
        <div className={cx("cs-row", row.state)}>
          <AgentMark id={agent.id} label={agent.label} off={!on} />
          <div className="nm">
            <b>
              {agent.label}
              {agent.custom ? <span className="cs-tag">added by you</span> : null}
              {row.original ? <span className="cs-tag">changed</span> : null}
              {usual === agent.id ? <span className="cs-badge">Default</span> : null}
              {(row.places ?? []).map((label) => (
                <span key={label} className="cs-tag" title={`Found in ${label} too`}>
                  in {label}
                </span>
              ))}
            </b>
            {row.state === "ready" ? (
              <small>
                {row.found.version ? `${row.found.version} · ` : ""}
                <code>{commandLine(agent.tui)}</code>
              </small>
            ) : row.state === "limited" ? (
              <small>{row.needs ? <>Chat view needs <code>{row.needs.bin}</code></> : "It has no chat program set"}</small>
            ) : (
              <small>Not looked for: Lume may not run its program yet</small>
            )}
          </div>
          {row.state === "limited" && install ? (
            <button type="button" className="ca-btn sm" onClick={() => page.copy(install, "Copied · paste it into a terminal")}>
              <Icon name="copy" />
              Copy install
            </button>
          ) : null}
          {row.state === "unknown" ? (
            <button type="button" className="ca-btn sm" onClick={() => page.allow(agent.tui.program)}>
              Allow {agent.tui.program}
            </button>
          ) : null}
          {workspace && row.enabledHere !== undefined ? (
            <button type="button" className="ca-btn ghost sm" title="Follow what is set for you" onClick={() => turn(row, null)}>
              As for you
            </button>
          ) : null}
          <IconButton icon="gear" label={`${agent.label}: how it is run`} pressed={open === agent.id} onClick={() => setOpen(open === agent.id ? null : agent.id)} />
          {agent.custom && !workspace ? null : <Switch checked={on} onChange={(next) => turn(row, next)} label={`Show ${agent.label} when starting a session${workspace ? " in this workspace" : ""}`} />}
        </div>
        {setup(row)}
      </div>
    );
  };

  const group = (title: string, rows: readonly AgentRow[], hint?: string) =>
    rows.length === 0 ? null : (
      <>
        <div className="cs-gh">
          {title} <span className="n">{rows.length}</span>
          {hint ? <span className="hint">· {hint}</span> : null}
        </div>
        <div className="cs-card">{rows.map(rowOf)}</div>
      </>
    );

  return (
    <>
      <Section title="Agents">
        <button type="button" className="ca-btn ghost sm" disabled={looking} onClick={onLook}>
          {looking ? <span className="cs-spin" /> : <Icon name="refresh" />}
          {looking ? "Looking…" : "Look again"}
        </button>
      </Section>
      {(snapshot.distros ?? [])
        .filter((distro) => !distro.allowed)
        .map((distro) => (
          <div key={distro.machine} className="cs-note place">
            <span>Lume may not look for agents in {distro.label} yet.</span>
            <span className="ca-grow" />
            <button type="button" className="ca-btn sm" onClick={() => page.allowOn(distro.machine, distro.label)}>
              Allow in {distro.label}
            </button>
          </div>
        ))}
      {group("Ready", groups.ready)}
      {group("Terminal only", groups.limited, "chat view needs a small helper")}
      {group("Not looked for", groups.unknown, "allow their programs to see whether they are here")}
      {groups.missing.length > 0 ? (
        <div className="cs-card cs-missing">
          <button type="button" className="cs-miss" aria-expanded={missing} onClick={() => setMissing(!missing)}>
            <Chevron open={missing} />
            <span className="marks">
              {groups.missing.slice(0, 6).map((row) => (
                <AgentMark key={row.agent.id} id={row.agent.id} label={row.agent.label} off />
              ))}
            </span>
            <span className="ca-grow">
              {groups.missing.length === 1 ? "1 more agent isn't installed" : `${groups.missing.length} more agents aren't installed`}
            </span>
            <span>{missing ? "Hide" : "Show"}</span>
          </button>
          <Reveal open={missing}>
            {groups.missing.map((row) => (
              <div key={row.agent.id} className="cs-item">
                <div className="cs-mrow">
                  <AgentMark id={row.agent.id} label={row.agent.label} size="sm" />
                  <span className="nm">{row.agent.label}</span>
                  {row.installTui ? (
                    <span className="cs-cmd">
                      <span className="p">$</span>
                      <code title={row.installTui}>{row.installTui}</code>
                      <IconButton icon="copy" small label={`Copy the install command of ${row.agent.label}`} onClick={() => page.copy(row.installTui ?? "", "Copied · paste it into a terminal")} />
                    </span>
                  ) : (
                    <span className="cs-cmd none">
                      <code>
                        <span className="p">not found:</span> {commandLine(row.agent.tui)}
                      </code>
                    </span>
                  )}
                  <IconButton icon="gear" small label={`${row.agent.label}: how it is run`} pressed={open === row.agent.id} onClick={() => setOpen(open === row.agent.id ? null : row.agent.id)} />
                </div>
                {setup(row)}
              </div>
            ))}
          </Reveal>
        </div>
      ) : null}
      {workspace ? null : <AddAgent page={page} />}
    </>
  );
}
