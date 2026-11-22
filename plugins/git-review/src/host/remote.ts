/**
 * Where a repository is kept, read from the address of its remote, and the page on
 * GitHub where a pull request is made from a branch.
 */

import type { Opened, Remote } from "../shared.ts";

/** The longest address the application opens, in bytes. */
export const LINK_MAX = 2048;

function parts(host: string, path: string): Remote | null {
  const names = path
    .replace(/\.git\/?$/, "")
    .split("/")
    .filter((name) => name !== "");
  const repo = names.pop();
  if (host === "" || repo === undefined || names.length === 0) return null;
  return { host: host.toLowerCase(), owner: names.join("/"), repo };
}

/**
 * Reads a remote's address in the forms git takes: `https://host/owner/repo.git`,
 * `git@host:owner/repo.git`, `ssh://git@host:22/owner/repo`. None for a folder or
 * anything else that names no host.
 */
export function parseRemote(address: string): Remote | null {
  const text = address.trim();
  const url = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(text);
  if (url) return parts(url[1] as string, url[2] as string);
  // The short form of ssh; a drive's letter and a colon is a folder on Windows.
  const short = /^(?:[^@/\s]+@)?([^/:\s]{2,}):(?!\/)(.+)$/.exec(text);
  if (short) return parts(short[1] as string, short[2] as string);
  return null;
}

/** Whether the page where a pull request is made is known for this remote. */
export function canOpen(remote: Remote | null): remote is Remote {
  return remote !== null && remote.host === "github.com";
}

/** A branch's name in an address: its slashes stay. */
function inPath(name: string): string {
  return name.split("/").map(encodeURIComponent).join("/");
}

/**
 * The page on GitHub that compares `branch` with `base` and offers a pull request,
 * with as much of the text filled in as the address can carry: the title and the
 * description, or the title, or neither.
 */
export function compareUrl(
  remote: Remote,
  base: string,
  branch: string,
  title: string,
  body: string,
  max = LINK_MAX,
): { url: string } & Opened {
  const page = `https://github.com/${inPath(remote.owner)}/${encodeURIComponent(remote.repo)}/compare/${inPath(base)}...${inPath(branch)}?expand=1`;
  const withTitle = title === "" ? page : `${page}&title=${encodeURIComponent(title)}`;
  const withAll = body === "" ? withTitle : `${withTitle}&body=${encodeURIComponent(body)}`;
  // What is written is all ASCII after encoding, so its length is its bytes.
  if (withAll.length <= max) return { url: withAll, carried: "all" };
  if (title !== "" && withTitle.length <= max) return { url: withTitle, carried: "title" };
  return { url: page, carried: "none" };
}
