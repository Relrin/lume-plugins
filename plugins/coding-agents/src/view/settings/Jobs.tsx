/**
 * The profile each kind of work runs with: one tile for each, with its choice.
 */

import type { ReactNode } from "react";

import { type Job, JOB_LABELS, JOBS, type Uses } from "../../shared.ts";
import { cx } from "../common.tsx";
import { JOB_NOTES } from "./model.ts";
import { type Page, Pick, Section } from "./parts.tsx";

const PICTURES: Readonly<Record<Job, ReactNode>> = {
  sessions: <path d="M12 5v14M5 12h14" />,
  review: (
    <>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M6 8.5v4a5 5 0 0 0 5 5h4.5" />
    </>
  ),
  commit: (
    <>
      <circle cx="12" cy="12" r="3.5" />
      <path d="M3 12h5.5M15.5 12H21" />
    </>
  ),
  pr: (
    <>
      <path d="M6 3v12M18 9v12" />
      <circle cx="6" cy="18" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
    </>
  ),
};

const INHERIT = "inherit";
const OFF = "off";

export function Jobs({ page, flashed, onChanged }: { page: Page; flashed: Job | null; onChanged(job: Job, profile: string | undefined): void }) {
  const { snapshot, scope, config, here } = page;
  const workspace = scope === "workspace";
  const uses: Uses = workspace ? (here.uses ?? {}) : config.uses;

  const set = (job: Job, chosen: string) => {
    const next: Record<string, string> = { ...uses };
    if (chosen === INHERIT) delete next[job];
    else if (chosen === OFF) {
      // For the user nothing chosen is off; a workspace says off over the user's choice.
      if (workspace) next[job] = "";
      else delete next[job];
    } else next[job] = chosen.slice(2);
    if (workspace) page.setHere({ uses: next });
    else page.save({ ...config, uses: next });
    onChanged(job, chosen.startsWith("p:") ? chosen.slice(2) : undefined);
  };

  return (
    <>
      <Section title="Jobs" note="· which profile each one runs" />
      <div className="cs-card cs-uses">
        {JOBS.map((job) => {
          const fixed = !workspace && snapshot.fileJobs.includes(job);
          const held = uses[job];
          const value = held === undefined ? (workspace ? INHERIT : OFF) : held === "" ? OFF : `p:${held}`;
          const none = job === "sessions" ? "Default agent" : "Off";
          return (
            <div key={job} className={cx("cs-use", flashed === job && "flash")}>
              <span className="k">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {PICTURES[job]}
                </svg>
                {JOB_LABELS[job]}
              </span>
              <Pick
                label={JOB_LABELS[job]}
                value={value}
                disabled={fixed}
                onChange={(chosen) => set(job, chosen)}
                options={[
                  ...(workspace ? [{ value: INHERIT, label: "As set for you" }] : []),
                  { value: OFF, label: none },
                  ...config.profiles.map((profile) => ({ value: `p:${profile.id}`, label: profile.name })),
                ]}
              />
              <small>{fixed ? "Set in config.toml, and changed there" : JOB_NOTES[job]}</small>
            </div>
          );
        })}
      </div>
    </>
  );
}
