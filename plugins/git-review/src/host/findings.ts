/**
 * What a reviewer agent found, read from its answer: the last fenced `json` block, a list
 * of `{path, line, endLine?, kind?, text}`. And where each finding goes: on its line, when
 * the line is in the file's diff, else on the first line of the diff, saying which line it
 * was about. Nothing here calls anything.
 */

import type { NoteKind } from "../shared.ts";

/** One finding, as the reviewer gave it and as it was kept. */
export interface Finding {
  readonly path: string;
  readonly line: number;
  readonly endLine?: number;
  readonly kind: NoteKind;
  readonly text: string;
}

/** The most findings taken from one answer, and the longest text kept of each. */
export const FINDINGS_MAX = 100;
const TEXT_MAX = 4000;

const KINDS: readonly NoteKind[] = ["change", "question", "nit"];

/** The fenced blocks of an answer, the last first. */
function fenced(answer: string): string[] {
  const blocks: string[] = [];
  const fence = /```[ \t]*([a-z]*)[^\n]*\n([\s\S]*?)```/gi;
  for (let found = fence.exec(answer); found !== null; found = fence.exec(answer)) {
    const lang = (found[1] ?? "").toLowerCase();
    if (lang === "" || lang === "json") blocks.push(found[2] ?? "");
  }
  return blocks.reverse();
}

/** A path as the reviewer wrote it, made one of the listed files, or null. */
function listedPath(path: string, files: readonly string[]): string | null {
  const tidy = path.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^[ab]\//, "");
  if (files.includes(tidy)) return tidy;
  // A path written from the repository's top folder down, with more before it.
  const ending = files.filter((file) => tidy.endsWith(`/${file}`));
  return ending.length === 1 ? (ending[0] ?? null) : null;
}

/**
 * The findings of an answer, or null when it holds no list that can be read. Findings on
 * files that were not reviewed, or with no line or text, are left out.
 */
export function parseFindings(answer: string, files: readonly string[]): Finding[] | null {
  for (const block of fenced(answer)) {
    let read: unknown;
    try {
      read = JSON.parse(block);
    } catch {
      continue;
    }
    const list = Array.isArray(read)
      ? read
      : Array.isArray((read as { findings?: unknown } | null)?.findings)
        ? ((read as { findings: unknown[] }).findings)
        : null;
    if (list === null) continue;
    const found: Finding[] = [];
    for (const one of list) {
      if (found.length >= FINDINGS_MAX) break;
      const given = (one ?? {}) as Record<string, unknown>;
      const path = typeof given["path"] === "string" ? listedPath(given["path"], files) : null;
      const line = Number(given["line"]);
      const text = typeof given["text"] === "string" ? given["text"].trim() : "";
      if (path === null || !Number.isInteger(line) || line < 1 || text === "") continue;
      const end = Number(given["endLine"]);
      const kind = KINDS.find((known) => known === given["kind"]) ?? "change";
      found.push({
        path,
        line,
        ...(Number.isInteger(end) && end > line ? { endLine: end } : {}),
        kind,
        text: text.slice(0, TEXT_MAX),
      });
    }
    return found;
  }
  return null;
}

/** A hunk of a file's diff, as far as finding a line goes. */
export interface Lines {
  readonly newStart: number;
  readonly newLines: number;
  /** The hunk as git wrote it: its `@@` line, then its lines. */
  readonly text: string;
}

/** Where a finding goes in a file's diff, with the line's text; null for a file with no diff. */
export function anchorOf(
  hunks: readonly Lines[],
  line: number,
): { line: number; quote: string; inDiff: boolean } | null {
  const first = hunks[0];
  if (first === undefined) return null;
  const hunk = hunks.find((one) => line >= one.newStart && line < one.newStart + Math.max(one.newLines, 1)) ?? null;
  const at = hunk === null ? first.newStart : line;
  const quote = newLineOf(hunk ?? first, at);
  return { line: at, quote, inDiff: hunk !== null };
}

/** The text of one line of a hunk's new side. */
function newLineOf(hunk: Lines, line: number): string {
  let at = hunk.newStart;
  for (const row of hunk.text.split("\n").slice(1)) {
    if (row.startsWith("-") || row.startsWith("\\")) continue;
    if (at === line) return row.slice(1);
    at += 1;
  }
  return "";
}
