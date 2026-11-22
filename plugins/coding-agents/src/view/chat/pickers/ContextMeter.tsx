/**
 * How full the agent's context is: a ring beside the model, and what it stands for when
 * it is opened. An agent says how much is in use and how much fits, and no more than
 * that, so the bar has one part.
 */

import type { Usage } from "../../../shared.ts";
import { short } from "../store.ts";

/** From here on the context is filling up, and it is said. */
const FILLING = 0.7;
/** From here on there is next to nothing left. */
const FULL = 0.9;

export interface Fill {
  readonly used: number;
  readonly size: number;
  /** How much is in use, from 0 to 1 and beyond where more is in use than fits. */
  readonly fraction: number;
  /** As a whole number of hundredths, never more than 100. */
  readonly percent: number;
  readonly tone: "ok" | "filling" | "full";
}

/** What a usage says of how full the context is, where it says both numbers. */
export function fillOf(usage: Usage | undefined): Fill | null {
  if (usage?.used === undefined || !usage.size) return null;
  const fraction = usage.used / usage.size;
  return {
    used: usage.used,
    size: usage.size,
    fraction,
    percent: Math.min(100, Math.round(fraction * 100)),
    tone: fraction >= FULL ? "full" : fraction >= FILLING ? "filling" : "ok",
  };
}

const ROUND = 2 * Math.PI * 7;

export function Ring({ fill }: { fill: Fill }) {
  return (
    <svg className="ca-ring" data-tone={fill.tone} width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle className="ca-ring-track" cx="9" cy="9" r="7" fill="none" strokeWidth="2.4" />
      <circle
        className="ca-ring-fill"
        cx="9"
        cy="9"
        r="7"
        fill="none"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={`${Math.min(1, fill.fraction) * ROUND} ${ROUND}`}
        transform="rotate(-90 9 9)"
      />
    </svg>
  );
}

export function ContextPanel({ usage, fill, model }: { usage: Usage; fill: Fill; model: string | undefined }) {
  const over = fill.used > fill.size;
  return (
    <>
      <div className="ca-gh">
        Context
        <span className="ca-ghr ca-cnum">
          {short(fill.used)} / {short(fill.size)} · {fill.percent}%
        </span>
      </div>
      <div className="ca-cbar" data-tone={fill.tone}>
        <span style={{ width: `${Math.min(100, fill.fraction * 100)}%` }} />
      </div>
      <div className="ca-crow">
        <span className="ca-cdot" data-tone={fill.tone} />
        In use<span className="ca-cv">{short(fill.used)}</span>
      </div>
      <div className="ca-crow">
        <span className="ca-cdot free" />
        Free<span className="ca-cv">{short(Math.max(0, fill.size - fill.used))}</span>
      </div>
      {usage.cost ? (
        <div className="ca-crow">
          <span className="ca-cdot none" />
          Cost so far<span className="ca-cv">{usage.cost}</span>
        </div>
      ) : null}
      {fill.tone !== "ok" ? (
        <div className="ca-cwarn">
          {over
            ? `${short(fill.used)} does not fit ${model ?? "the model"}'s ${short(fill.size)} window. The agent will summarise what came before.`
            : fill.tone === "full"
              ? `${fill.percent}% full. The agent will summarise what came before soon.`
              : `${fill.percent}% full.`}
        </div>
      ) : null}
    </>
  );
}
