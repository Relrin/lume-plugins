/**
 * Where folders are. A session on this machine reports a folder of this machine; one in
 * WSL, over SSH or on a Rex server is somewhere else and reports its machine and the
 * folder there. Nothing here calls anything.
 */

import type { Known, Place } from "../shared.ts";

/** What tells a folder of one machine from the same path on another. */
export function placeKey(at: Place): string {
  return at.machine === undefined ? at.root : `${at.machine}\n${at.root}`;
}

/** A place, with what to call its machine where that is another. */
export function knownOf(machine: string | undefined, label: string | undefined, folder: string): Known {
  return machine === undefined ? { root: folder } : { machine, label: label ?? machine, root: folder };
}

/**
 * A folder as a session reported it, as a path: a `file://` address is taken apart,
 * and anything else is a path already.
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

/** What a session's `cwd` report says, as a path of this machine: its `url`. */
export function reportedFolder(details: unknown): string | null {
  const told = (details ?? {}) as Record<string, unknown>;
  const url = typeof told["url"] === "string" ? told["url"] : null;
  if (url !== null && url !== "") return folderOf(url);
  // As some older reports had it.
  const cwd = told["cwd"];
  return typeof cwd === "string" && cwd !== "" ? folderOf(cwd) : null;
}

/** Where a session is, as its `place` report or its entry gives it, if that has a folder. */
export function reportedPlace(details: unknown): Known | null {
  const told = (details ?? {}) as Record<string, unknown>;
  const machine = told["machine"];
  const folder = told["folder"];
  if (typeof machine !== "string" || machine === "" || typeof folder !== "string" || folder === "") {
    return null;
  }
  const label = typeof told["label"] === "string" && told["label"] !== "" ? told["label"] : machine;
  return { machine, label, root: folder };
}
