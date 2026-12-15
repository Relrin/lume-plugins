/**
 * What a turn took, read from the agent's answer to it. The protocol's own `usage` says
 * how the turn's tokens split; some agents also say, under `_meta.quota`, what each model
 * took, which counts the subagents a turn started as well. An agent that says neither
 * leaves the turn's tokens unknown.
 */

import type { ModelTokens, Tokens } from "../shared.ts";

/** What a turn took, so far as the agent said. */
export interface Took {
  readonly tokens?: Tokens;
  readonly models?: readonly ModelTokens[];
}

function count(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

/** Keeps the counts that are there, under our names. */
function tokens(pairs: readonly (readonly [keyof Tokens, unknown])[]): Tokens | undefined {
  const out: Partial<Record<keyof Tokens, number>> = {};
  for (const [key, value] of pairs) {
    const n = count(value);
    if (n !== undefined) out[key] = n;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** The protocol's split of a turn's tokens. */
function fromUsage(usage: Record<string, unknown>): Tokens | undefined {
  return tokens([
    ["input", usage["inputTokens"]],
    ["cacheRead", usage["cachedReadTokens"]],
    ["cacheWrite", usage["cachedWriteTokens"]],
    ["output", usage["outputTokens"]],
    ["thought", usage["thoughtTokens"]],
    ["total", usage["totalTokens"]],
  ]);
}

/** The same split, as `_meta.quota.token_count` words it. */
function fromQuota(counted: Record<string, unknown>): Tokens | undefined {
  return tokens([
    ["input", counted["inputTokens"]],
    ["cacheRead", counted["cachedInputTokens"]],
    ["cacheWrite", counted["cachedWriteTokens"]],
    ["output", counted["outputTokens"]],
    ["thought", counted["reasoningOutputTokens"]],
    ["total", counted["totalTokens"]],
  ]);
}

/** A total where the agent gave none: the parts, which do not overlap where it gives them all. */
function totalOf(given: Tokens): number {
  return given.total ?? (given.input ?? 0) + (given.cacheRead ?? 0) + (given.cacheWrite ?? 0) + (given.output ?? 0);
}

/** What the answer to a prompt says the turn took. */
export function tookOf(answer: unknown): Took {
  const given = record(answer);
  if (!given) return {};
  const usage = record(given["usage"]);
  const quota = record(record(given["_meta"])?.["quota"]);
  const counted = record(quota?.["token_count"]);
  const turn = (usage ? fromUsage(usage) : undefined) ?? (counted ? fromQuota(counted) : undefined);
  const models: ModelTokens[] = [];
  for (const one of Array.isArray(quota?.["model_usage"]) ? (quota["model_usage"] as unknown[]) : []) {
    const row = record(one);
    const model = row?.["model"];
    const split = record(row?.["token_count"]);
    if (typeof model !== "string" || model === "" || !split) continue;
    const total = totalOf(fromQuota(split) ?? {});
    if (total > 0) models.push({ model, total });
  }
  return { ...(turn ? { tokens: turn } : {}), ...(models.length > 0 ? { models } : {}) };
}

/** Two counts of tokens together; a count only one of them has is kept as it is. */
export function addTokens(a: Tokens | undefined, b: Tokens): Tokens {
  if (!a) return b;
  const out: Partial<Record<keyof Tokens, number>> = {};
  for (const key of ["input", "cacheRead", "cacheWrite", "output", "thought", "total"] as const) {
    const x = a[key];
    const y = b[key];
    if (x !== undefined || y !== undefined) out[key] = (x ?? 0) + (y ?? 0);
  }
  return out;
}

/** Two tallies by model together, largest first. */
export function addModels(a: readonly ModelTokens[] | undefined, b: readonly ModelTokens[]): ModelTokens[] {
  const all = new Map<string, number>();
  for (const one of [...(a ?? []), ...b]) all.set(one.model, (all.get(one.model) ?? 0) + one.total);
  return [...all].map(([model, total]) => ({ model, total })).sort((x, y) => y.total - x.total);
}
