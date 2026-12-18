/**
 * Which agent session changed which file. The agents plugin says, for each session, the
 * paths its tools changed, and for each subagent the paths of the tools that ran under
 * it. Here those paths are matched with the files that are changed now in a repository:
 * a file is the session's when one of its tools changed it, and a subagent's, not its
 * parent's, when the tool ran under the subagent. A file several sessions changed is
 * each of theirs. Nothing here calls anything.
 */

import type { Place, Source } from "../shared.ts";

/** An agent session as the agents plugin's `sessions` gives it, with what is read here. */
export interface AgentSession {
  readonly key: string;
  readonly pane?: string;
  readonly kind?: string;
  readonly agent?: string;
  readonly label: string;
  readonly title: string;
  readonly state: string;
  readonly cwd?: string;
  readonly place?: { readonly machine?: string; readonly folder?: string };
  readonly touched?: readonly string[];
  readonly subs?: readonly {
    readonly key: string;
    readonly title: string;
    readonly state: string;
    readonly touched?: readonly string[];
  }[];
}

/**
 * Whether an agent may have written to the disk between two readings of the sessions:
 * one that was working stopped (it ended its turn, asks the user something, or went
 * away), or the files its tools changed are not the ones they were. Its writing changes
 * no terminal's command, so nothing else says the repository should be read again.
 * A session seen for the first time does not count: the repository is read as it is.
 */
export function agentsWrote(before: readonly AgentSession[], after: readonly AgentSession[]): boolean {
  const now = new Map(after.map((session) => [session.key, session]));
  for (const was of before) {
    const is = now.get(was.key);
    if (was.state === "work" && is?.state !== "work") return true;
    if (is === undefined) continue;
    if (JSON.stringify(was.touched ?? []) !== JSON.stringify(is.touched ?? [])) return true;
  }
  return false;
}

/** A subagent's key among every session's: its session's, then its own. */
export function subKey(session: string, sub: string): string {
  return `${session}#${sub}`;
}

/** A path as it is compared: forward slashes, no slash at its end, a drive's case let go. */
function tidy(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  const trimmed = slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
  return /^[a-z]:/i.test(trimmed) ? trimmed.toLowerCase() : trimmed;
}

function absolute(path: string): boolean {
  return path.startsWith("/") || /^[a-z]:[\\/]/i.test(path) || path.startsWith("\\\\");
}

/**
 * A path a tool changed, as a path of the repository: relative to its top folder, with
 * forward slashes. A relative path is taken from the session's folder. Null for a path
 * outside the repository.
 */
export function inRepository(root: string, path: string, folder?: string): string | null {
  const whole = absolute(path) || folder === undefined ? path : `${folder.replace(/[\\/]+$/, "")}/${path}`;
  if (!absolute(whole)) return null;
  const top = tidy(root);
  const at = tidy(whole);
  if (!at.startsWith(`${top}/`)) return null;
  // The original spelling is kept past the root, so the path is git's.
  const rest = whole.replace(/\\/g, "/").slice(top.length + 1);
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return null;
      continue;
    }
    parts.push(part);
  }
  return parts.length === 0 ? null : parts.join("/");
}

/** Whether a session runs on the machine a repository is on. */
function sameMachine(session: AgentSession, repo: Place): boolean {
  return (session.place?.machine ?? undefined) === (repo.machine ?? undefined);
}

/**
 * The sessions and subagents that changed files that are changed now, each with those
 * files, in the order the sessions are given and each session before its subagents.
 * Those that changed none of them are left out. `changed` is the repository's changed
 * paths, as git gives them.
 */
export function sourcesOf(repo: Place, changed: readonly string[], sessions: readonly AgentSession[]): Source[] {
  // Git's paths are matched whatever their case where the repository is on a drive.
  const fold = /^[a-z]:/i.test(repo.root);
  const key = (path: string) => (fold ? path.toLowerCase() : path);
  const now = new Map<string, string>();
  for (const path of changed) now.set(key(path), path);
  const found: Source[] = [];
  for (const session of sessions) {
    if (!sameMachine(session, repo)) continue;
    const folder = session.place?.folder ?? session.cwd;
    const pick = (paths: readonly string[] | undefined): string[] => {
      const files = new Set<string>();
      for (const path of paths ?? []) {
        const inside = inRepository(repo.root, path, folder);
        const named = inside === null ? undefined : now.get(key(inside));
        if (named !== undefined) files.add(named);
      }
      return [...files];
    };
    const subs = (session.subs ?? []).map((sub) => ({ sub, files: pick(sub.touched) }));
    const theirs = new Set(subs.flatMap((one) => one.files));
    const own = pick(session.touched).filter((path) => !theirs.has(path));
    const base = {
      ...(session.agent === undefined ? {} : { agent: session.agent }),
      label: session.label,
    };
    if (own.length > 0) {
      found.push({ key: session.key, session: session.key, title: session.title, state: session.state, ...base, files: own });
    }
    for (const { sub, files } of subs) {
      if (files.length === 0) continue;
      found.push({
        key: subKey(session.key, sub.key),
        session: session.key,
        sub: sub.key,
        title: sub.title,
        state: sub.state,
        ...base,
        files,
      });
    }
  }
  return found;
}
