/**
 * What the sidebar shows, made from what the application says: the machines, their
 * workspaces and the terminals in them. Nothing here asks anything of the application;
 * the plugin's code gives it what it was told.
 */

import {
  DEFAULT_SETTINGS,
  type Detail,
  FLAG_KEYS,
  type Flags,
  type Focus,
  type Host,
  type HostKind,
  type Item,
  type Settings,
  type Space,
} from "./shared.ts";

/** How many tints a workspace may be drawn in. */
export const TINTS = 5;

/** A host as `hosts.list` gives it. */
export interface HostIn {
  readonly id: string;
  readonly kind: HostKind;
  readonly label: string;
  readonly state: "connected" | "connecting" | "waiting" | "failed" | "idle";
  readonly latencyMs?: number;
  readonly sessions?: readonly { id: string; name: string; shown: boolean }[];
}

/** A workspace as `workspace.list` gives it. */
export interface WorkspaceIn {
  readonly name: string;
  readonly open: boolean;
  readonly holds: boolean;
  readonly current: boolean;
  readonly root?: string | null;
}

/** A session as `sessions.list` gives it. */
export interface SessionIn {
  readonly session: string;
  readonly program: string;
  readonly exited: boolean;
  readonly pane?: string;
  readonly title?: string;
  readonly workspace?: string;
  readonly place?: { readonly label?: string };
}

export interface Told {
  readonly hosts: readonly HostIn[];
  readonly workspaces: readonly WorkspaceIn[];
  readonly sessions: readonly SessionIn[];
  readonly focus: Focus | null;
}

/** Which of the tints a name is drawn in: the same one each time. */
export function tintOf(name: string): number {
  // FNV-1a over the name's UTF-16 units.
  let hash = 0x811c9dc5;
  for (let at = 0; at < name.length; at += 1) {
    hash ^= name.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % TINTS;
}

/** The letter on a workspace's tile. */
export function letterOf(name: string): string {
  const first = [...name.trim()][0];
  return first === undefined ? "?" : first.toUpperCase();
}

/** What a host's row says at its right. */
export function metaOf(host: HostIn): string {
  if (host.kind === "local") return "local";
  if (host.kind === "ssh") return "SSH";
  if (host.kind === "wsl") return "WSL";
  switch (host.state) {
    case "connected":
      return host.latencyMs === undefined ? "Rex" : `Rex · ${host.latencyMs} ms`;
    case "connecting":
      return "connecting…";
    case "waiting":
    case "failed":
      return "offline";
    case "idle":
      return "Rex";
  }
}

/** A name for a new workspace that none has yet: `workspace-1`, `workspace-2`… */
export function freeName(taken: Iterable<string>, base = "workspace"): string {
  const names = new Set(taken);
  for (let n = 1; ; n += 1) {
    const name = `${base}-${n}`;
    if (!names.has(name)) return name;
  }
}

/** A program as it is named: its file's name, without a folder or `.exe`. */
export function programName(program: string): string {
  const file = program.split(/[\\/]/).pop() ?? program;
  return file.replace(/\.exe$/i, "") || program;
}

/** A terminal as a row of the list. */
function itemOf(session: SessionIn): Item {
  const said = session.title?.trim() ?? "";
  // A shell that titles itself with the path it was started from is named by its program.
  const title = said === "" || /^(?:[a-z]:)?[\\/][^\s]*$/i.test(said) ? programName(said || session.program) : said;
  return {
    key: session.session,
    type: "term",
    title,
    state: "idle",
    ...(session.pane === undefined ? {} : { pane: session.pane }),
    ...(session.place?.label === undefined ? {} : { sub: session.place.label }),
  };
}

/** The hosts, each with its workspaces, as the sidebar lists them. */
export function build(told: Told): Host[] {
  const byWorkspace = new Map<string, Item[]>();
  for (const session of told.sessions) {
    if (session.exited || session.workspace === undefined) continue;
    const items = byWorkspace.get(session.workspace) ?? [];
    items.push(itemOf(session));
    byWorkspace.set(session.workspace, items);
  }
  // With no window that has the keyboard, the workspace the application calls current
  // is the one in use.
  const inUse = told.focus?.workspace ?? told.workspaces.find((one) => one.current)?.name;
  const local: Space[] = told.workspaces.map((workspace) => {
    const open = workspace.open || workspace.holds;
    return {
      key: `local:${workspace.name}`,
      name: workspace.name,
      letter: letterOf(workspace.name),
      tint: tintOf(workspace.name),
      open,
      current: open && workspace.name === inUse,
      items: open ? (byWorkspace.get(workspace.name) ?? []) : [],
    };
  });
  return told.hosts.map((host) => {
    if (host.kind === "local") {
      return { id: host.id, kind: host.kind, label: host.label, meta: metaOf(host), adds: true, spaces: local };
    }
    const spaces: Space[] = (host.sessions ?? []).map((session) => ({
      key: `${host.id}:${session.id}`,
      name: session.name,
      letter: letterOf(session.name),
      tint: tintOf(session.name),
      open: session.shown,
      current: session.shown,
      rex: { host: host.id, session: session.id },
      items: [],
    }));
    return {
      id: host.id,
      kind: host.kind,
      label: host.label,
      meta: metaOf(host),
      // A server not reached yet is reached by showing a session of it.
      adds: host.kind === "rex" && (host.state === "connected" || host.state === "idle"),
      spaces,
    };
  });
}

const DETAILS: readonly Detail[] = ["detailed", "balanced", "minimal"];

/** The settings, from what the configuration says, with anything unusable left at its default. */
export function settingsOf(given: unknown): Settings {
  const read = (typeof given === "object" && given !== null ? given : {}) as Record<string, unknown>;
  const overrides: Partial<Record<keyof Flags, boolean>> = {};
  const written = read["overrides"];
  if (typeof written === "object" && written !== null) {
    for (const key of FLAG_KEYS) {
      const value = (written as Record<string, unknown>)[key];
      if (typeof value === "boolean") overrides[key] = value;
    }
  }
  const detail = read["detail"];
  return {
    layout: read["layout"] === "split" ? "split" : DEFAULT_SETTINGS.layout,
    detail: DETAILS.includes(detail as Detail) ? (detail as Detail) : DEFAULT_SETTINGS.detail,
    density: read["density"] === "compact" ? "compact" : DEFAULT_SETTINGS.density,
    overrides,
    terminals: read["terminals"] === true,
  };
}
