/**
 * Reading git's log as it arrives. The view is handed the bytes git writes, piece by
 * piece, and takes the commits out of them itself: a piece may end anywhere, in the
 * middle of a commit or of a character, so what is not whole yet is kept for the next.
 */

import { type Commit, LOG_FIELD, LOG_RECORD } from "../shared.ts";

/** How many fields a commit's record has: `LOG_FORMAT` in `shared.ts`. */
const FIELDS = 6;

export class LogReader {
  readonly #decoder = new TextDecoder("utf-8");
  /** The start of a record whose end has not come. */
  #rest = "";

  /** The commits that are whole after this piece. */
  push(piece: Uint8Array): Commit[] {
    return this.#take(this.#decoder.decode(piece, { stream: true }));
  }

  /** The stream is over: nothing more is waited for. */
  end(): Commit[] {
    const found = this.#take(this.#decoder.decode());
    this.#rest = "";
    return found;
  }

  #take(text: string): Commit[] {
    const all = this.#rest === "" ? text : this.#rest + text;
    const commits: Commit[] = [];
    let from = 0;
    for (;;) {
      const to = all.indexOf(LOG_RECORD, from);
      if (to === -1) break;
      const commit = parseRecord(all, from, to);
      if (commit !== null) commits.push(commit);
      from = to + 1;
    }
    this.#rest = from === 0 ? all : all.slice(from);
    return commits;
  }
}

/** The commit written between `from` and `to` of `text`, if that is one. */
function parseRecord(text: string, from: number, to: number): Commit | null {
  // Git ends each record with a line break, which comes before the next one.
  let start = from;
  while (start < to && text.charCodeAt(start) === 10) start += 1;
  const ends: number[] = [];
  let at = start;
  while (ends.length < FIELDS - 1) {
    const next = text.indexOf(LOG_FIELD, at);
    if (next === -1 || next >= to) return null;
    ends.push(next);
    at = next + 1;
  }
  const [hashEnd = 0, parentsEnd = 0, authorEnd = 0, timeEnd = 0, refsEnd = 0] = ends;
  const hash = text.slice(start, hashEnd);
  if (hash === "") return null;
  const parents = text.slice(hashEnd + 1, parentsEnd);
  const refs = text.slice(timeEnd + 1, refsEnd);
  return {
    hash,
    short: hash.slice(0, 7),
    parents: parents === "" ? [] : parents.split(" "),
    author: text.slice(parentsEnd + 1, authorEnd),
    time: Number(text.slice(authorEnd + 1, timeEnd)) || 0,
    refs: refs === "" ? [] : refs.split(", "),
    // The subject is last, so a separator inside it is part of it.
    subject: text.slice(refsEnd + 1, to),
  };
}
