/**
 * What an agent is sent: a review written out as text it can act on. Each note names
 * its file and line, quotes the line it is about, and says what kind of note it is, so
 * the agent need not guess what the reviewer was looking at.
 */

import type { HunkInfo, Note, NoteKind, RepositoryInfo } from "../shared.ts";

const KIND: Record<NoteKind, string> = {
  change: "Change requested",
  question: "Question",
  nit: "Nit",
};

function where(note: Note): string {
  const lines =
    note.endLine !== undefined && note.endLine !== note.line
      ? `${note.line}-${note.endLine}`
      : String(note.line);
  return `${note.path}:${lines}${note.side === "deletions" ? " (removed line)" : ""}`;
}

function quoted(text: string): string[] {
  return text
    .split("\n")
    .slice(0, 6)
    .map((line) => `    > ${line}`);
}

function one(note: Note, number: number | null): string[] {
  const lines = [`${number === null ? "" : `${number}. `}[${KIND[note.kind]}] ${where(note)}`];
  if (note.quote.trim() !== "") lines.push(...quoted(note.quote));
  for (const line of note.text.split("\n")) lines.push(`    ${line}`);
  return lines;
}

function heading(repository: RepositoryInfo | null): string {
  if (!repository) return "Review of your changes:";
  const branch = repository.branch ?? repository.head ?? "";
  return `Review of your changes in ${repository.name}${branch === "" ? "" : ` (${branch})`}:`;
}

/** A whole review: the notes, then the changes that were rejected. */
export function reviewText(
  repository: RepositoryInfo | null,
  notes: readonly Note[],
  rejected: readonly { readonly path: string; readonly hunks: readonly HunkInfo[] }[],
): string {
  const lines = [heading(repository), ""];
  notes.forEach((note, at) => {
    lines.push(...one(note, at + 1), "");
  });
  if (rejected.length > 0) {
    lines.push("Rejected changes, which I am reverting in the working tree:");
    for (const file of rejected) {
      for (const hunk of file.hunks) lines.push(`  - ${file.path} ${hunk.header}`);
    }
    lines.push("");
  }
  const asks = notes.some((note) => note.kind === "question");
  lines.push(
    notes.length === 0
      ? "Do not bring the rejected changes back."
      : `Please address ${notes.length === 1 ? "this note" : "these notes"}${
          asks ? ", and answer the questions before changing anything they are about" : ""
        }.`,
  );
  return lines.join("\n");
}

/** One note alone, as a request to fix what it says. */
export function noteText(repository: RepositoryInfo | null, note: Note): string {
  const ask = note.kind === "question" ? "Please answer this:" : "Please fix this:";
  return [heading(repository), "", ...one(note, null), "", ask].join("\n");
}
