/**
 * How full the agent's context is: a ring beside the model, and what it stands for when
 * it is opened. What fills it is estimated from the conversation (see `context.ts`); what
 * the last turn and the conversation took is shown as the agent counts it, where it does.
 * Agents differ in that: some say nothing past how full the context is.
 */

import type { Block, Tokens, Usage } from "../../../shared.ts";
import { short } from "../store.ts";
import { spreadOf } from "./context.ts";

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

/** The rows of a count of tokens, in the order the model meets them. */
const TOKEN_ROWS: readonly (readonly [keyof Tokens, string])[] = [
  ["cacheRead", "Read from cache"],
  ["cacheWrite", "Written to cache"],
  ["input", "New input"],
  ["output", "Output"],
  ["thought", "Of it, thinking"],
];

function totalOf(tokens: Tokens): number {
  return tokens.total ?? (tokens.input ?? 0) + (tokens.cacheRead ?? 0) + (tokens.cacheWrite ?? 0) + (tokens.output ?? 0);
}

function TokenRows({ tokens }: { tokens: Tokens }) {
  return (
    <>
      {TOKEN_ROWS.filter(([key]) => (tokens[key] ?? 0) > 0).map(([key, label]) => (
        <div key={key} className={key === "thought" ? "ca-crow ca-csub" : "ca-crow"}>
          {label}
          <span className="ca-cv">{short(tokens[key] ?? 0)}</span>
        </div>
      ))}
    </>
  );
}

export function ContextPanel({
  usage,
  fill,
  model,
  blocks,
}: {
  usage: Usage;
  fill: Fill;
  model: string | undefined;
  blocks: readonly Block[];
}) {
  const over = fill.used > fill.size;
  const spread = spreadOf(blocks, fill.used);
  const whole = Math.max(fill.size, fill.used);
  const { turn, spent } = usage;
  const models = usage.models ?? [];
  // By model, the subagents' tokens are counted too, which the turn's own split leaves out.
  const all = models.length > 0 ? models.reduce((sum, one) => sum + one.total, 0) : spent ? totalOf(spent) : 0;
  // The conversation's figures say more than the last turn's once there are more turns, or more models.
  const since = spent !== undefined && (turn === undefined || all !== totalOf(turn) || models.length > 1);
  return (
    <div className="ca-ctx">
      <div className="ca-gh">
        Context
        <span className="ca-ghr ca-cnum" data-tone={fill.tone}>
          {short(fill.used)} / {short(fill.size)} · {fill.percent}%
        </span>
      </div>
      <div className="ca-cbar" role="img" aria-label={`${fill.percent}% of the context is in use`}>
        {spread.parts.map((part) => (
          <span key={part.id} data-part={part.id} style={{ width: `${(part.tokens / whole) * 100}%` }} />
        ))}
      </div>
      {spread.parts.map((part) => (
        <div key={part.id} className="ca-crow">
          <span className="ca-cdot" data-part={part.id} />
          {part.label}
          <span className="ca-cv">≈ {short(part.tokens)}</span>
        </div>
      ))}
      <div className="ca-crow">
        <span className="ca-cdot free" />
        Free<span className="ca-cv">{short(Math.max(0, fill.size - fill.used))}</span>
      </div>
      <div className="ca-cnote">
        {spread.summarised
          ? "The agent has summarised older parts of the conversation, so the split is rough."
          : "The split is estimated from the conversation shown here."}
      </div>
      {turn ? (
        <>
          <hr className="ca-hr" />
          <div className="ca-gh">
            Last turn<span className="ca-ghr ca-cnum">{short(totalOf(turn))}</span>
          </div>
          <TokenRows tokens={turn} />
        </>
      ) : null}
      {since || usage.cost ? (
        <>
          <hr className="ca-hr" />
          <div className="ca-gh">
            This conversation{since ? <span className="ca-ghr ca-cnum">{short(all)}</span> : null}
          </div>
          {models.length > 1
            ? models.map((one) => (
                <div key={one.model} className="ca-crow">
                  <span className="ca-cmodel">{one.model}</span>
                  <span className="ca-cv">{short(one.total)}</span>
                </div>
              ))
            : null}
          {usage.cost ? (
            <div className="ca-crow">
              Cost so far<span className="ca-cv">{usage.cost}</span>
            </div>
          ) : null}
        </>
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
    </div>
  );
}
