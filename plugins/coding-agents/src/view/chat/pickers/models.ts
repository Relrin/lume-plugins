/**
 * The rows of the model picker, from the models an agent offers: the ones last picked,
 * then all of them, by where they run when the agent names that with the model; or the
 * ones that match what was typed, best first. Nothing here draws anything.
 */

import type { Model } from "../../../shared.ts";

export type Row =
  | { readonly t: "head"; readonly key: string; readonly label: string; readonly count: number }
  | {
      readonly t: "group";
      readonly key: string;
      readonly provider: string;
      readonly label: string;
      readonly count: number;
      readonly open: boolean;
      /** The model in force is one of its. */
      readonly current: boolean;
    }
  | {
      readonly t: "model";
      readonly key: string;
      readonly model: Model;
      /** The group it is listed under, where it is under one. */
      readonly provider?: string;
      readonly current: boolean;
      /** Where it runs, said beside it where it is not under its group. */
      readonly where?: string;
    };

/** The most models that are listed as last picked. */
export const RECENT_MAX = 4;
/** With fewer models than this there is nothing to search or to remember. */
export const SEARCH_FROM = 7;

/** The parts of a model's id that say where it runs, before the model's own name. */
function parts(id: string): string[] {
  return id
    .split("/")
    .slice(0, -1)
    .map((part) => part.replace(/^~/, ""))
    .filter((part) => part !== "");
}

/** Where a model runs, where the agent names it before the model: `openrouter/…`. */
export function providerOf(id: string, depth = 0): string {
  return parts(id)[depth] ?? "";
}

/**
 * How deep in the models' ids the place they are listed by lies: the first part, or the
 * second where every model has the same first one, as with an agent that reaches all
 * its models through one service. -1 where they are not listed by place at all.
 */
export function depthOf(models: readonly Model[]): number {
  for (const depth of [0, 1]) {
    const places = new Set(models.map((model) => providerOf(model.id, depth)));
    places.delete("");
    if (places.size >= 2) return depth;
    if (places.size === 0) return -1;
  }
  return -1;
}

/** Whether the models are listed by where they run: when they run in several places. */
export function grouped(models: readonly Model[]): boolean {
  return depthOf(models) >= 0;
}

/** What the names of several things all begin with, up to a mark that ends a prefix. */
export function sharedPrefix(names: readonly string[]): string {
  if (names.length < 2) return "";
  let shared = names[0] ?? "";
  for (const name of names) {
    while (shared !== "" && !name.startsWith(shared)) shared = shared.slice(0, -1);
  }
  const slash = shared.lastIndexOf("/");
  const colon = shared.lastIndexOf(": ");
  const end = Math.max(slash < 0 ? 0 : slash + 1, colon < 0 ? 0 : colon + 2);
  return shared.slice(0, end);
}

/** How well a model matches what was typed: lower is better, -1 not at all. */
function score(model: Model, query: string): number {
  const name = model.name.toLowerCase();
  const id = model.id.toLowerCase();
  if (name.startsWith(query)) return 0;
  if (new RegExp(`(^|[\\s/:._-])${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(name)) return 1;
  if (name.includes(query)) return 2;
  if (id.includes(query)) return 3;
  if ((model.description ?? "").toLowerCase().includes(query)) return 4;
  return -1;
}

/** The models that match what was typed, best first, in the agent's order otherwise. */
export function matching(models: readonly Model[], query: string): Model[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === "") return [...models];
  return models
    .map((model, at) => ({ model, at, score: score(model, wanted) }))
    .filter((one) => one.score >= 0)
    .sort((one, other) => one.score - other.score || one.at - other.at)
    .map((one) => one.model);
}

/** A name in pieces, the ones that are what was typed marked. */
export function marked(name: string, query: string): { text: string; hit: boolean }[] {
  const wanted = query.trim().toLowerCase();
  const at = wanted === "" ? -1 : name.toLowerCase().indexOf(wanted);
  if (at < 0) return [{ text: name, hit: false }];
  return [
    { text: name.slice(0, at), hit: false },
    { text: name.slice(at, at + wanted.length), hit: true },
    { text: name.slice(at + wanted.length), hit: false },
  ].filter((piece) => piece.text !== "");
}

export interface Listing {
  readonly query: string;
  /** The model in force. */
  readonly current: string | undefined;
  /** The models last picked, newest first. */
  readonly recent: readonly string[];
  /** The groups that are unfolded, by where their models run. */
  readonly open: ReadonlySet<string>;
}

export function rowsOf(models: readonly Model[], listing: Listing): Row[] {
  const rows: Row[] = [];
  const row = (model: Model, section: string, provider?: string, where?: string): Row => ({
    t: "model",
    key: `${section}:${model.id}`,
    model,
    ...(provider !== undefined ? { provider } : {}),
    current: model.id === listing.current,
    ...(where ? { where } : {}),
  });
  if (listing.query.trim() !== "") {
    const found = matching(models, listing.query);
    rows.push({ t: "head", key: "h:found", label: "Matches", count: found.length });
    for (const model of found) rows.push(row(model, "q", undefined, providerOf(model.id)));
    return rows;
  }
  const many = models.length >= SEARCH_FROM;
  const recent = many
    ? listing.recent
        .map((id) => models.find((model) => model.id === id))
        .filter((model): model is Model => model !== undefined)
        .slice(0, RECENT_MAX)
    : [];
  if (recent.length > 0) {
    rows.push({ t: "head", key: "h:recent", label: "Recent", count: recent.length });
    for (const model of recent) rows.push(row(model, "r", undefined, providerOf(model.id)));
  }
  if (!grouped(models)) {
    if (recent.length > 0) rows.push({ t: "head", key: "h:all", label: "All models", count: models.length });
    for (const model of models) rows.push(row(model, "m"));
    return rows;
  }
  const depth = depthOf(models);
  const by = new Map<string, Model[]>();
  for (const model of models) {
    const provider = providerOf(model.id, depth);
    by.set(provider, [...(by.get(provider) ?? []), model]);
  }
  const here = listing.current === undefined ? undefined : providerOf(listing.current, depth);
  // Where the model in force runs comes first; then the places with the most models.
  const providers = [...by.keys()].sort(
    (one, other) =>
      Number(other === here) - Number(one === here) ||
      (by.get(other)?.length ?? 0) - (by.get(one)?.length ?? 0) ||
      one.localeCompare(other),
  );
  for (const provider of providers) {
    const own = by.get(provider) ?? [];
    const open = listing.open.has(provider);
    rows.push({
      t: "group",
      key: `g:${provider}`,
      provider,
      label: provider === "" ? "Other" : provider,
      count: own.length,
      open,
      current: provider === here,
    });
    if (open) for (const model of own) rows.push(row(model, "m", provider));
  }
  return rows;
}

/** The rows the keyboard stops on. */
export function stops(rows: readonly Row[]): Row[] {
  return rows.filter((row) => row.t !== "head");
}

/** The row the keyboard moves to from another, up or down, going round at the ends. */
export function moved(rows: readonly Row[], from: string | null, by: 1 | -1): string | null {
  const among = stops(rows);
  if (among.length === 0) return null;
  const at = among.findIndex((row) => row.key === from);
  if (at < 0) return (by === 1 ? among[0] : among[among.length - 1])?.key ?? null;
  return among[(at + by + among.length) % among.length]?.key ?? null;
}
