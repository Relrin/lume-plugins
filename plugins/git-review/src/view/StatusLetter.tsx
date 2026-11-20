/** The one letter that says how a file differs, as every list of files shows it. */

import type { FileEntry } from "../shared.ts";

const LETTERS: Record<string, string> = {
  M: "Modified",
  A: "Added",
  D: "Deleted",
  R: "Renamed",
  C: "Copied",
  U: "Conflicted",
  T: "Type changed",
  "?": "Untracked",
};

/** The one letter that says how a file differs. */
export function StatusLetter({ file }: { file: Pick<FileEntry, "status" | "untracked"> }) {
  const letter = file.untracked ? "U" : file.status;
  const tone = file.untracked ? "untracked" : file.status === "U" ? "conflict" : file.status;
  return (
    <span className="rv-st" data-status={tone} title={LETTERS[file.untracked ? "?" : file.status]}>
      {letter}
    </span>
  );
}
