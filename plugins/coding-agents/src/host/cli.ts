/**
 * The plugin's words on the command line: `lume agent run`, which runs a profile once
 * and prints what the agent answers as it comes, and `lume agent list`.
 *
 * A word's command is called with what was typed, and then again and again with what
 * it gave back as `next`, until it gives a code; each call is answered within a short
 * while, so a long run is many calls.
 */

import type { AgentState } from "../shared.ts";
import type { Allow, Runs } from "./runs.ts";

export const RUN_USAGE = 'usage: lume agent run [--profile <name>] [--cwd <folder>] [--allow-edits] "prompt"';

/** What one call of a word's command gives back. */
export interface VerbStep {
  out?: string;
  err?: string;
  next?: { ticket: string; at: number; line: boolean };
  code?: number;
}

export type ParsedRun =
  | { ok: true; profile?: string; cwd?: string; allow: Allow; prompt: string }
  | { ok: false; help: boolean; why: string };

/**
 * Reads what was typed after `lume agent run`. The words that are no option are the
 * prompt, joined; what was piped in comes after them, or is the prompt by itself.
 */
export function parseRun(argv: readonly string[], stdin: string | undefined): ParsedRun {
  const words: string[] = [];
  let profile: string | undefined;
  let cwd: string | undefined;
  let allow: Allow = "deny";
  let plain = false;
  for (let at = 0; at < argv.length; at += 1) {
    const word = argv[at] as string;
    if (plain || !word.startsWith("-") || word === "-") {
      words.push(word);
      continue;
    }
    if (word === "--") {
      plain = true;
      continue;
    }
    if (word === "--help" || word === "-h") return { ok: false, help: true, why: "" };
    if (word === "--allow-edits") {
      allow = "profile";
      continue;
    }
    const [name, given] = word.includes("=") ? [word.slice(0, word.indexOf("=")), word.slice(word.indexOf("=") + 1)] : [word, undefined];
    if (name !== "--profile" && name !== "-p" && name !== "--cwd") {
      return { ok: false, help: false, why: `${name} is not an option of this command.` };
    }
    let value = given;
    if (value === undefined) {
      at += 1;
      value = argv[at];
    }
    if (value === undefined || value === "") return { ok: false, help: false, why: `${name} needs a value.` };
    if (name === "--cwd") cwd = value;
    else profile = value;
  }
  const typed = words.join(" ").trim();
  const piped = (stdin ?? "").trim() === "" ? "" : (stdin as string);
  const prompt = typed !== "" && piped !== "" ? `${typed}\n\n${piped}` : typed !== "" ? typed : piped;
  if (prompt.trim() === "") return { ok: false, help: false, why: "There is no prompt." };
  return {
    ok: true,
    ...(profile !== undefined ? { profile } : {}),
    ...(cwd !== undefined ? { cwd } : {}),
    allow,
    prompt,
  };
}

/** A folder that was typed, from the folder it was typed in. */
export function folderFrom(base: string, typed: string | undefined): string {
  if (typed === undefined) return base;
  if (/^([A-Za-z]:[\\/]|[\\/])/.test(typed) || base === "") return typed;
  const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
  return `${base.replace(/[\\/]+$/, "")}${sep}${typed}`;
}

/**
 * A folder as a path. A shell may say where it is as an address, `file://host/C:/src`,
 * and a program is not started in an address.
 */
export function folderOf(cwd: string): string {
  const address = /^file:\/\/[^/]*(\/.*)$/i.exec(cwd);
  if (!address) return cwd;
  let path = address[1] as string;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Left as it was written.
  }
  const drive = /^\/([A-Za-z]:)(\/.*)?$/.exec(path);
  return drive ? `${drive[1]}${(drive[2] ?? "/").replace(/\//g, "\\")}` : path;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Why an answer that ended is not whole, where it is not. */
const CUT: Readonly<Record<string, string>> = {
  max_tokens: "the answer was cut off: it reached the model's limit",
  max_turn_requests: "the agent stopped after as many steps as it takes in one turn",
  refusal: "the agent declined to go on with this",
  output_limit: "the answer was cut off: it was longer than a run collects",
};

/** One call of `lume agent run`'s command. */
export async function runVerb(runs: Runs, args: unknown): Promise<VerbStep> {
  const asked = record(args);
  const next = asked["next"];
  if (next === undefined || next === null) {
    const argv = Array.isArray(asked["argv"]) ? asked["argv"].filter((word): word is string => typeof word === "string") : [];
    const parsed = parseRun(argv, typeof asked["stdin"] === "string" ? asked["stdin"] : undefined);
    if (!parsed.ok) {
      if (parsed.help) return { out: `${RUN_USAGE}\n`, code: 0 };
      return { err: `lume agent run: ${parsed.why}\n${RUN_USAGE}\n`, code: 2 };
    }
    try {
      const started = await runs.start({
        ...(parsed.profile !== undefined ? { profile: parsed.profile } : {}),
        cwd: folderFrom(typeof asked["cwd"] === "string" ? asked["cwd"] : "", parsed.cwd),
        allow: parsed.allow,
        prompt: parsed.prompt,
      });
      return { next: { ticket: started.ticket, at: 0, line: true } };
    } catch (error) {
      return { err: `lume agent run: ${messageOf(error)}\n`, code: 1 };
    }
  }
  const held = record(next);
  const ticket = typeof held["ticket"] === "string" ? held["ticket"] : "";
  const from = typeof held["at"] === "number" ? held["at"] : 0;
  let step: Awaited<ReturnType<Runs["step"]>>;
  try {
    step = await runs.step(ticket, from, asked["cancel"] === true);
  } catch (error) {
    return { err: `lume agent run: ${messageOf(error)}\n`, code: 1 };
  }
  // Whether what was printed so far ends a line, so that the last one can be ended.
  const line = step.text === "" ? held["line"] !== false : step.text.endsWith("\n");
  const out = step.text;
  if (step.state === "running") {
    return { ...(out !== "" ? { out } : {}), next: { ticket, at: step.at, line } };
  }
  const ended = `${out}${line ? "" : "\n"}`;
  const printed = ended !== "" ? { out: ended } : {};
  if (step.state === "cancelled") return { ...printed, code: 130 };
  if (step.state === "failed") {
    return { ...printed, err: `lume agent run: ${step.message ?? "the run failed"}\n`, code: 1 };
  }
  const cut = step.stop !== undefined ? CUT[step.stop] : undefined;
  return { ...printed, ...(cut !== undefined ? { err: `lume agent run: ${cut}\n` } : {}), code: 0 };
}

/** A profile or an agent, as `lume agent list` prints it. */
export interface ListRow {
  readonly kind: "profile" | "agent";
  readonly id: string;
  /** The agent a profile runs. */
  readonly agent?: string;
  readonly name: string;
  readonly state: AgentState | "off";
}

const STATE_WORDS: Readonly<Record<ListRow["state"], string>> = {
  ready: "ready",
  limited: "terminal-only",
  missing: "missing",
  unknown: "unknown",
  off: "off",
};

/** The lines of `lume agent list`: one for each profile, then one for each agent. */
export function listLines(rows: readonly ListRow[]): string {
  const cells = rows.map((row) => [row.kind, row.id, row.agent ?? "-", STATE_WORDS[row.state], row.name]);
  const widths = [0, 1, 2, 3].map((column) => Math.max(0, ...cells.map((row) => (row[column] as string).length)));
  return cells
    .map((row) => row.map((cell, column) => (column < 4 ? cell.padEnd(widths[column] as number) : cell)).join("  ").trimEnd())
    .map((line) => `${line}\n`)
    .join("");
}
