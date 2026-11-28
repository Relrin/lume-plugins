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
  type ItemState,
  type Settings,
  type Space,
  STATES,
  type Tile,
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

/** An agent session as the Coding agents add-on gives it. */
export interface AgentIn {
  readonly key: string;
  readonly pane: string;
  readonly session?: string;
  readonly kind: "chat" | "terminal";
  readonly agent?: string;
  readonly provider?: string;
  readonly label: string;
  readonly title: string;
  readonly state: ItemState;
  readonly since: number;
  readonly place?: { readonly label?: string };
  readonly subs?: readonly { key: string; title: string; state: ItemState; since: number }[];
}

/** A pane with the workspace its tab belongs to, as `workspace.panes` gives it. */
export interface PaneIn {
  readonly pane: string;
  readonly workspace: string;
}

export interface Told {
  readonly hosts: readonly HostIn[];
  readonly workspaces: readonly WorkspaceIn[];
  readonly sessions: readonly SessionIn[];
  readonly focus: Focus | null;
  /** Every pane with its workspace, chats' among them. */
  readonly panes: readonly PaneIn[];
  /** The agent sessions, or null while the Coding agents add-on cannot be asked. */
  readonly agents: readonly AgentIn[] | null;
}

/** How an agent is marked, and what the mark is called. */
export function tileOf(agent: Pick<AgentIn, "agent" | "provider" | "label">): { tile: Tile; kindLabel: string } {
  if (agent.provider === "ollama" || agent.agent === "qwen") return { tile: "local", kindLabel: "Local model" };
  if (agent.agent === "claude") return { tile: "claude", kindLabel: "Claude Code" };
  if (agent.agent === "codex") return { tile: "codex", kindLabel: "Codex" };
  // An agent on another machine is named with it: the mark is the agent's alone.
  return { tile: "other", kindLabel: agent.label.replace(/ on .*$/, "") };
}

/** What a row is called from what its session says, named by its program where it says a path. */
function titled(said: string | undefined, fallback: string): string {
  const text = said?.trim() ?? "";
  if (text === "") return fallback;
  return /^(?:[a-z]:)?[\\/][^\s]*$/i.test(text) ? programName(text) : text;
}

/** An agent as a row of the list. */
function agentItem(agent: AgentIn): Item {
  return {
    key: agent.key,
    type: "agent",
    title: titled(agent.title, agent.label),
    state: agent.state,
    since: agent.since,
    pane: agent.pane,
    ...tileOf(agent),
    ...(agent.place?.label === undefined ? {} : { sub: agent.place.label }),
    subs: (agent.subs ?? []).map((sub) => ({ key: sub.key, title: sub.title, state: sub.state, since: sub.since })),
  };
}

/** Agents first, what needs the user before what does not, the latest first within a state. */
function inOrder(items: Item[]): Item[] {
  const rank = (item: Item) => (item.type === "term" ? STATES.length : STATES.indexOf(item.state));
  return items.sort((a, b) => rank(a) - rank(b) || (b.since ?? 0) - (a.since ?? 0));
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
  // A shell that titles itself with the path it was started from is named by its program.
  const title = titled(session.title, programName(session.program));
  return {
    key: session.session,
    type: "term",
    title,
    state: "idle",
    ...(session.pane === undefined ? {} : { pane: session.pane }),
    ...(session.place?.label === undefined ? {} : { sub: session.place.label }),
    subs: [],
  };
}

/** The hosts, each with its workspaces, as the sidebar lists them. */
export function build(told: Told): Host[] {
  const byWorkspace = new Map<string, Item[]>();
  const put = (workspace: string, item: Item) => {
    const items = byWorkspace.get(workspace) ?? [];
    items.push(item);
    byWorkspace.set(workspace, items);
  };
  const agents = told.agents ?? [];
  // A terminal an agent runs in is listed as the agent.
  const agentSessions = new Set(agents.flatMap((agent) => (agent.session === undefined ? [] : [agent.session])));
  const paneWorkspace = new Map(told.panes.map((one) => [one.pane, one.workspace]));
  for (const session of told.sessions) {
    if (session.exited || session.workspace === undefined) continue;
    if (session.pane !== undefined && !paneWorkspace.has(session.pane)) paneWorkspace.set(session.pane, session.workspace);
    if (agentSessions.has(session.session)) continue;
    put(session.workspace, itemOf(session));
  }
  /** Agents in a server's layout, which is no workspace's: they go under its session on show. */
  const onServer: Item[] = [];
  for (const agent of agents) {
    const workspace = paneWorkspace.get(agent.pane);
    if (workspace !== undefined) put(workspace, agentItem(agent));
    else onServer.push(agentItem(agent));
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
      items: open ? inOrder(byWorkspace.get(workspace.name) ?? []) : [],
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
      items: session.shown ? inOrder(onServer.splice(0)) : [],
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
