/**
 * The Sidebar page of the settings: where the sidebar is, how agents are laid out, how
 * much each row says and how roomy rows are, beside a live preview. Each change is
 * written to the configuration at once, by the plugin's code, and the sidebar follows.
 */

import { HostError, Segmented, Switch, useHostEvent, useView } from "@lume/plugin-kit";
import { useCallback, useEffect, useState } from "react";

import {
  CALLS,
  DEFAULT_SETTINGS,
  type Detail,
  EVENTS,
  type Flags,
  flagsOf,
  overridesWith,
  presetOf,
  type SettingKey,
  type Settings,
} from "../../shared.ts";
import { Preview } from "./Preview.tsx";

const HINT: Readonly<Record<Detail | "custom", string>> = {
  detailed: "Everything: branches, git status, pull requests, times and every item.",
  balanced: "Git status and pull requests, with done and idle items folded away.",
  minimal: "Just agents and what needs you, with roomier rows.",
  custom: "Custom: your own mix of the switches below.",
};

const WORKSPACE_SWITCHES: readonly { key: keyof Flags; label: string; help: string }[] = [
  { key: "branch", label: "Branches and worktrees", help: "Branch name and a row per worktree" },
  { key: "git", label: "Git status", help: "Uncommitted ●3, to push ↑1, to pull ↓1" },
  { key: "pr", label: "Pull requests", help: "PR number next to the workspace or worktree" },
];

const ROW_SWITCHES: readonly { key: keyof Flags; label: string; help: string }[] = [
  { key: "time", label: "Times", help: "How long each item has been running" },
  { key: "subs", label: "Subagents", help: "Nested under the agent that started them" },
  { key: "quiet", label: "Fold done and idle items", help: "Shows “3 quiet”; what needs you always stays visible" },
];

/** One switch row: its label and help, and the switch. */
function SwitchRow({ label, help, on, set }: { label: string; help: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <div className="st-row">
      <span className="st-row-text">
        <span className="st-row-label">{label}</span>
        <span className="st-row-help">{help}</span>
      </span>
      <Switch checked={on} onChange={set} label={label} />
    </div>
  );
}

/** One of the two ways of laying out agents, as a card with a sketch of it. */
function LayoutCard({
  value,
  title,
  text,
  checked,
  pick,
}: {
  value: Settings["layout"];
  title: string;
  text: string;
  checked: boolean;
  pick: () => void;
}) {
  return (
    <button type="button" role="radio" aria-checked={checked} className="st-card" data-checked={checked ? "" : undefined} onClick={pick}>
      <span className="st-thumb" aria-hidden="true">
        {value === "tabs" ? (
          <>
            <span className="st-thumb-tabs">
              <span data-on="" />
              <span />
            </span>
            <span className="st-thumb-bar" data-strong="" style={{ width: "70%" }} />
            <span className="st-thumb-bar" data-in="" style={{ width: "55%" }} />
            <span className="st-thumb-bar" data-in="" style={{ width: "60%" }} />
            <span className="st-thumb-bar" data-strong="" style={{ width: "65%" }} />
          </>
        ) : (
          <>
            <span className="st-thumb-bar" data-strong="" style={{ width: "60%" }} />
            <span className="st-thumb-bar" data-strong="" style={{ width: "50%" }} />
            <span className="st-thumb-line" />
            <span className="st-thumb-bar" style={{ width: "75%" }} />
            <span className="st-thumb-bar" style={{ width: "65%" }} />
          </>
        )}
      </span>
      <span className="st-card-words">
        <span className="st-card-title">{title}</span>
        <span className="st-card-text">{text}</span>
      </span>
    </button>
  );
}

export function Page() {
  const view = useView();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [problem, setProblem] = useState<string | null>(null);

  useHostEvent<Settings>(EVENTS.settings, setSettings);
  useEffect(() => {
    view.host.call<Settings>(CALLS.settings).then(setSettings, () => undefined);
  }, [view]);

  /** Writes settings, showing them at once; the configuration's answer follows as an event. */
  const write = useCallback(
    (changes: readonly [SettingKey, unknown][], next: Settings) => {
      setSettings(next);
      setProblem(null);
      void (async () => {
        for (const [key, value] of changes) {
          await view.host.call(CALLS.setSetting, { key, value: value ?? null });
        }
      })().catch((error: unknown) => {
        setProblem(error instanceof HostError || error instanceof Error ? error.message : String(error));
        view.host.call<Settings>(CALLS.settings).then(setSettings, () => undefined);
      });
    },
    [view],
  );

  const flags = flagsOf(settings);
  const preset = presetOf(flags);
  const flip = (key: keyof Flags) => (on: boolean) => {
    const overrides = overridesWith(settings, key, on);
    write([["overrides", Object.keys(overrides).length === 0 ? null : overrides]], { ...settings, overrides });
  };

  return (
    <div className="st-page">
      <div className="st-controls">
        <p className="st-intro">
          Choose how much detail the Workspaces and Agents tabs show. Fewer details make busy workspaces easier to scan.
        </p>

        <section className="st-section">
          <h2>Position</h2>
          <div className="st-seg">
            <Segmented
              label="Sidebar position"
              value={settings.position}
              onChange={(position) => write([["position", position]], { ...settings, position })}
              options={[
                { value: "left", label: "Left" },
                { value: "right", label: "Right" },
                { value: "hidden", label: "Hidden" },
              ]}
            />
          </div>
        </section>

        <section className="st-section">
          <h2>Agents layout</h2>
          <div role="radiogroup" aria-label="Agents layout" className="st-cards">
            <LayoutCard
              value="tabs"
              title="In a tab"
              text="Workspaces | Agents tabs, agents under their workspace"
              checked={settings.layout === "tabs"}
              pick={() => write([["layout", "tabs"]], { ...settings, layout: "tabs" })}
            />
            <LayoutCard
              value="split"
              title="Split below workspaces"
              text="Workspaces show names only, sessions below"
              checked={settings.layout === "split"}
              pick={() => write([["layout", "split"]], { ...settings, layout: "split" })}
            />
          </div>
        </section>

        <section className="st-section">
          <h2>Detail</h2>
          <div className="st-seg st-seg-tall">
            <Segmented
              label="Detail preset"
              value={preset ?? ("" as Detail)}
              onChange={(detail) => write([["detail", detail], ["overrides", null]], { ...settings, detail, overrides: {} })}
              options={[
                { value: "detailed", label: "Detailed" },
                { value: "balanced", label: "Balanced" },
                { value: "minimal", label: "Minimal" },
              ]}
            />
          </div>
          <p className="st-hint">{HINT[preset ?? "custom"]}</p>
        </section>

        <section className="st-section st-switches">
          <h2>Workspaces</h2>
          {WORKSPACE_SWITCHES.map((one) => (
            <SwitchRow key={one.key} label={one.label} help={one.help} on={flags[one.key]} set={flip(one.key)} />
          ))}
        </section>

        <section className="st-section st-switches">
          <h2>Rows</h2>
          {ROW_SWITCHES.map((one) => (
            <SwitchRow key={one.key} label={one.label} help={one.help} on={flags[one.key]} set={flip(one.key)} />
          ))}
          <SwitchRow
            label="Plain terminals"
            help="List terminals under their workspace, beside the agents"
            on={settings.terminals}
            set={(terminals) => write([["terminals", terminals]], { ...settings, terminals })}
          />
        </section>

        <section className="st-section">
          <h2>Density</h2>
          <div className="st-seg st-seg-tall">
            <Segmented
              label="Density"
              value={settings.density}
              onChange={(density) => write([["density", density]], { ...settings, density })}
              options={[
                { value: "compact", label: "Compact" },
                { value: "comfortable", label: "Comfortable" },
              ]}
            />
          </div>
        </section>

        {problem === null ? null : (
          <p className="st-problem" role="alert">
            {problem}
          </p>
        )}
      </div>

      <aside className="st-pv" aria-label="Live preview">
        <div className="st-cap">
          <span>Live preview</span>
          <span>built-in</span>
        </div>
        <Preview settings={settings} />
        <p className="st-pv-text">
          The Workspace screen's sidebar at its real width. It's live: open subagents, unfold quiet items, switch to Agents or use
          a workspace's "+", or a machine's "+" to add a workspace. Saved to the configuration under{" "}
          <code>[plugins."addons.sidebar"]</code>.
        </p>
      </aside>
    </div>
  );
}
