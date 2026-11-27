/**
 * Who gets a note. Each note may name an agent session that is open, or a new one to
 * be started for it; one that names nobody goes to whoever a review goes to by
 * default. Nothing here calls anything: the plugin's code says what sessions there
 * are, and these decide who gets what and in what order they are asked.
 */

import type { Job, JobProfile, Jobs, Note, Place, Recipient, Start, Target } from "../shared.ts";
import { tidyPath } from "./patch.ts";

/** Everyone a note can be sent to now. */
export interface Reach {
  readonly sessions: readonly Target[];
  readonly starts: readonly Start[];
  readonly jobs: Jobs;
}

export const NOBODY: Reach = { sessions: [], starts: [], jobs: {} };

function text(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

/** Where a session is, as the agents plugin tells of it, if that is another machine. */
function placeOf(value: unknown): Pick<Target, "place"> {
  const told = (value ?? {}) as Record<string, unknown>;
  const machine = text(told["machine"]);
  if (machine === undefined) return {};
  const folder = text(told["folder"]);
  return {
    place: {
      machine,
      label: text(told["label"]) ?? machine,
      ...(folder === undefined ? {} : { folder }),
    },
  };
}

/**
 * The sessions an agents plugin that only knows terminals tells of: each a pane, the
 * program in it, and its title.
 */
export function fromList(found: unknown): Reach {
  if (!Array.isArray(found)) return NOBODY;
  const sessions: Target[] = [];
  for (const one of found as readonly Record<string, unknown>[]) {
    const pane = text(one?.["pane"]);
    if (pane === undefined) continue;
    const program = text(one["program"]) ?? "agent";
    const cwd = text(one["cwd"]);
    sessions.push({
      id: pane,
      pane,
      kind: "terminal",
      label: program,
      title: text(one["title"]) ?? program,
      ...(cwd === undefined ? {} : { cwd }),
      ...placeOf(one["place"]),
    });
  }
  return { sessions, starts: [], jobs: {} };
}

/** What an agents plugin that knows chats and profiles tells of, taken with care. */
export function fromTargets(found: unknown): Reach {
  const told = (found ?? {}) as Record<string, unknown>;
  const sessions: Target[] = [];
  for (const one of Array.isArray(told["sessions"]) ? (told["sessions"] as Target[]) : []) {
    if (text(one?.pane) === undefined) continue;
    sessions.push({
      id: text(one.id) ?? one.pane,
      pane: one.pane,
      kind: one.kind === "chat" ? "chat" : "terminal",
      ...(text(one.agent) === undefined ? {} : { agent: one.agent }),
      label: text(one.label) ?? "agent",
      title: text(one.title) ?? text(one.label) ?? "agent",
      ...(text(one.cwd) === undefined ? {} : { cwd: one.cwd }),
      ...placeOf(one.place),
      ...(one.busy === true ? { busy: true } : {}),
    });
  }
  const starts: Start[] = [];
  for (const one of Array.isArray(told["starts"]) ? (told["starts"] as Start[]) : []) {
    const agent = text(one?.agent);
    if (agent === undefined) continue;
    starts.push({
      ...(text(one.profile) === undefined ? {} : { profile: one.profile }),
      agent,
      label: text(one.label) ?? agent,
    });
  }
  const chosen = (told["jobs"] ?? {}) as { readonly [job in Job]?: Partial<JobProfile> };
  const jobs: { [job in Job]?: JobProfile } = {};
  for (const job of ["review", "commit", "pr"] as const) {
    const profile = text(chosen[job]?.profile);
    if (profile !== undefined) jobs[job] = { profile, label: text(chosen[job]?.label) ?? profile };
  }
  return { sessions, starts, jobs };
}

/** A recipient as a view gave it, or none if it is not one. */
export function recipientOf(value: unknown): Recipient | undefined {
  const given = (value ?? {}) as Record<string, unknown>;
  if (given["kind"] === "session") {
    const pane = text(given["pane"]);
    return pane === undefined ? undefined : { kind: "session", pane };
  }
  if (given["kind"] !== "new") return undefined;
  const profile = text(given["profile"]);
  const agent = text(given["agent"]);
  return {
    kind: "new",
    ...(profile === undefined ? {} : { profile }),
    ...(agent === undefined ? {} : { agent }),
  };
}

/** A folder as it is compared: a drive's letter and a Windows path's case do not count. */
function folded(path: string): string {
  const tidy = tidyPath(path);
  return /^[a-z]:\//i.test(tidy) || tidy.startsWith("//") ? tidy.toLowerCase() : tidy;
}

/** Whether a folder is the repository's top folder or inside it. */
export function inFolder(cwd: string | undefined, root: string | null): boolean {
  if (cwd === undefined || root === null) return false;
  const inner = folded(cwd);
  const outer = folded(root);
  return inner === outer || inner.startsWith(outer.endsWith("/") ? outer : `${outer}/`);
}

/**
 * Whether a session is in the repository: on the same machine, and in its top folder
 * or inside it. A folder of another machine is never taken for one of this one, nor
 * the other way round.
 */
export function inRepository(one: Pick<Target, "cwd" | "place">, at: Place | null): boolean {
  if (at === null) return false;
  if (at.machine === undefined) return one.place === undefined && inFolder(one.cwd, at.root);
  return one.place?.machine === at.machine && inFolder(one.place.folder, at.root);
}

/** The repository a snapshot's information names, as a place. */
export function placeOfRepository(
  repository: { readonly root: string; readonly machine?: string } | null | undefined,
): Place | null {
  if (!repository) return null;
  return repository.machine === undefined
    ? { root: repository.root }
    : { machine: repository.machine, root: repository.root };
}

/** What tells one recipient from another. */
export function keyOf(to: Recipient): string {
  return to.kind === "session" ? `s:${to.pane}` : `n:${to.profile ?? ""}:${to.agent ?? ""}`;
}

/** The start a new session's recipient names, where there is such a one. */
export function startOf(to: Recipient, reach: Reach): Start | undefined {
  if (to.kind !== "new") return undefined;
  if (to.profile !== undefined) return reach.starts.find((one) => one.profile === to.profile);
  return reach.starts.find((one) => one.profile === undefined && one.agent === to.agent);
}

/** Whether a recipient can be sent to now: a session must still be open. */
export function reachable(to: Recipient, reach: Reach): boolean {
  if (to.kind === "session") return reach.sessions.some((one) => one.pane === to.pane);
  return true;
}

/**
 * Who a note that names nobody goes to: the session in this repository if there is
 * exactly one; or a new session with the profile reviews are done with, if one is
 * chosen; or the first session there is.
 *
 * For a repository on another machine a new session is no one: agents are started on
 * this machine, where that repository's folder is not. There it is a session on that
 * machine, the one in the repository or else the first.
 */
export function defaultRecipient(at: Place | null, reach: Reach): Recipient | null {
  const here = reach.sessions.filter((one) => inRepository(one, at));
  const [only] = here;
  if (here.length === 1 && only) return { kind: "session", pane: only.pane };
  if (at?.machine !== undefined) {
    const there = here[0] ?? reach.sessions.find((one) => one.place?.machine === at.machine);
    return there ? { kind: "session", pane: there.pane } : null;
  }
  if (reach.jobs.review) return { kind: "new", profile: reach.jobs.review.profile };
  const [first] = reach.sessions;
  return first ? { kind: "session", pane: first.pane } : null;
}

const TITLE_MAX = 32;

/** A recipient in a few words, as in "to Claude · fix the tax rounding". */
export function labelOf(to: Recipient, reach: Reach): string {
  if (to.kind === "session") {
    const session = reach.sessions.find((one) => one.pane === to.pane);
    if (!session) return "a session that is closed";
    const title = session.title.trim();
    if (title === "" || title.toLowerCase() === session.label.toLowerCase()) return session.label;
    return `${session.label} · ${title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title}`;
  }
  const start = startOf(to, reach);
  const name =
    start?.label ??
    (to.profile !== undefined && to.profile === reach.jobs.review?.profile
      ? reach.jobs.review.label
      : (to.profile ?? to.agent));
  return name === undefined ? "a new reviewer" : `a new ${name} reviewer`;
}

/** The notes that go to one recipient together. */
export interface Group {
  readonly to: Recipient;
  readonly label: string;
  readonly notes: readonly Note[];
  /** The list of rejected changes goes with this one's text. */
  readonly rejected: boolean;
}

export interface Grouped {
  readonly groups: readonly Group[];
  /** How many notes go to the default recipient because their own is gone. */
  readonly moved: number;
  /** The notes there is nobody to send to. */
  readonly left: readonly Note[];
}

/**
 * Parts the notes by whom they are for, sessions that are open first and new ones
 * after. A note for a session that is gone, or for nobody, goes to `fallback`; with
 * `everyone`, all of them go there. The rejected changes go with the fallback's notes,
 * or alone to it when it has none.
 */
export function groupNotes(
  notes: readonly Note[],
  reach: Reach,
  fallback: Recipient | null,
  rejected: boolean,
  everyone?: Recipient,
): Grouped {
  const usual = everyone ?? fallback;
  const held = new Map<string, { to: Recipient; notes: Note[] }>();
  const left: Note[] = [];
  let moved = 0;
  for (const note of notes) {
    let to = everyone ?? note.to ?? usual;
    if (to !== null && !reachable(to, reach)) {
      to = usual !== null && reachable(usual, reach) ? usual : null;
      if (to !== null) moved += 1;
    }
    if (to === null) {
      left.push(note);
      continue;
    }
    const key = keyOf(to);
    const group = held.get(key) ?? { to, notes: [] };
    group.notes.push(note);
    held.set(key, group);
  }
  let carrier: string | null = null;
  if (rejected) {
    if (usual !== null && reachable(usual, reach)) {
      carrier = keyOf(usual);
      if (!held.has(carrier)) held.set(carrier, { to: usual, notes: [] });
    } else {
      carrier = [...held.keys()][0] ?? null;
    }
  }
  const groups = [...held.entries()]
    .map(
      ([key, group]): Group => ({
        to: group.to,
        label: labelOf(group.to, reach),
        notes: group.notes,
        rejected: key === carrier,
      }),
    )
    .sort((a, b) => Number(a.to.kind === "new") - Number(b.to.kind === "new"));
  return { groups, moved, left };
}

/** How sending to one recipient went. */
export interface Delivery {
  readonly group: Group;
  readonly went: "sent" | "declined" | "failed" | "skipped";
  /** Why not, for one that did not go. */
  readonly why?: string;
}

/**
 * Sends to each recipient in turn. One that fails does not stop the others; after the
 * user said no to one, the rest are not asked about.
 */
export async function deliverAll(
  groups: readonly Group[],
  deliver: (group: Group) => Promise<void>,
  isDecline: (error: unknown) => boolean,
): Promise<Delivery[]> {
  const went: Delivery[] = [];
  let declined = false;
  for (const group of groups) {
    if (declined) {
      went.push({ group, went: "skipped", why: "not asked after you declined" });
      continue;
    }
    try {
      await deliver(group);
      went.push({ group, went: "sent" });
    } catch (error) {
      if (isDecline(error)) {
        declined = true;
        went.push({ group, went: "declined", why: "declined" });
      } else {
        went.push({
          group,
          went: "failed",
          why: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }
  return went;
}
