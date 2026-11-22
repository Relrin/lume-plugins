/**
 * What a new session uses, in one line: a profile or else an agent, how it is opened,
 * and what those come to.
 */

import type { Defaults, Uses } from "../../shared.ts";
import { AgentMark } from "./brand.tsx";
import { outcomeOf } from "./model.ts";
import { type Choice, type Page, Pick } from "./parts.tsx";

/** In a workspace, what follows the user's own choice. */
const AS_YOURS = "As set for you";
const INHERIT = "inherit";

export function NewSessions({ page }: { page: Page }) {
  const { snapshot, scope, config, here } = page;
  const workspace = scope === "workspace";
  const uses: Uses = workspace ? (here.uses ?? {}) : config.uses;
  const defaults: Defaults = workspace ? (here.defaults ?? {}) : config.defaults;
  const fixed = !workspace && snapshot.fileJobs.includes("sessions");

  const setUse = (chosen: string) => {
    const next: Record<string, string> = { ...uses };
    if (chosen === INHERIT) delete next["sessions"];
    else if (chosen === "" && !workspace) delete next["sessions"];
    else next["sessions"] = chosen;
    if (workspace) page.setHere({ uses: next });
    else page.save({ ...config, uses: next });
  };
  const setDefault = (key: keyof Defaults, value: string) => {
    const next: Record<string, string> = { ...(defaults as Record<string, string>) };
    if (value === "") delete next[key];
    else next[key] = value;
    if (workspace) page.setHere({ defaults: next as Defaults });
    else page.save({ ...config, defaults: next as Defaults });
  };

  const profiles: Choice[] = config.profiles.map((profile) => ({ value: profile.id, label: profile.name }));
  const profileValue = uses.sessions === undefined ? (workspace ? INHERIT : "") : uses.sessions;
  const found = outcomeOf(snapshot, scope);
  const agents: Choice[] = snapshot.agents
    .filter((row) => row.state !== "missing")
    .map((row) => ({
      value: row.agent.id,
      label: row.state === "limited" ? `${row.agent.label} (terminal only)` : row.agent.label,
    }));

  return (
    <div className="cs-card cs-defbar">
      <span className="lb">New sessions</span>
      <Pick
        label="Profile for new sessions"
        width={150}
        value={profileValue}
        disabled={fixed}
        onChange={setUse}
        options={[...(workspace ? [{ value: INHERIT, label: AS_YOURS }] : []), { value: "", label: "No profile" }, ...profiles]}
      />
      {found.profile === null ? (
        <Pick
          label="Default agent"
          width={180}
          value={defaults.agent ?? ""}
          onChange={(agent) => setDefault("agent", agent)}
          options={[{ value: "", label: workspace ? AS_YOURS : "The first agent found" }, ...agents]}
        />
      ) : null}
      <Pick
        label="Open agents as"
        width={170}
        value={defaults.view ?? ""}
        onChange={(view) => setDefault("view", view)}
        options={[
          { value: "", label: workspace ? AS_YOURS : "As set in Settings" },
          { value: "terminal", label: "In a terminal" },
          { value: "ui", label: "In a chat view" },
        ]}
      />
      <span className="ca-grow" />
      <span className="res" title={fixed ? "The profile for new sessions is set in config.toml" : undefined}>
        →{" "}
        {found.agent ? (
          <>
            <AgentMark id={found.agent.agent.id} label={found.agent.agent.label} size="xs" />
            <span>
              <b>{found.agent.agent.label}</b>
              {found.model ? ` · ${found.model}` : ""}, {found.view === "terminal" ? "terminal" : "chat"}
            </span>
          </>
        ) : (
          <span>no agent found</span>
        )}
      </span>
    </div>
  );
}
