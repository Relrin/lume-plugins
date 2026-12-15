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
  type GitState,
  type Blocked,
  type Host,
  type HostKind,
  type HostState,
  type Item,
  type ItemState,
  markOf,
  type Place,
  type Pull,
  type ReviewerItem,
  type Settings,
  type Space,
  STATES,
  type Tile,
  type Tree,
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
  /** Why a server is not connected, as a sentence. */
  readonly reason?: string;
  readonly sessions?: readonly { id: string; name: string; shown: boolean }[];
}

/** A workspace as `workspace.list` gives it. */
export interface WorkspaceIn {
  readonly name: string;
  readonly open: boolean;
  readonly holds: boolean;
  readonly current: boolean;
  readonly root?: string | null;
  /** The host its terminals start on, as a distribution of WSL; none for this machine. */
  readonly host?: string | null;
}

/** A session as `sessions.list` gives it. */
export interface SessionIn {
  readonly session: string;
  readonly program: string;
  readonly exited: boolean;
  readonly pane?: string;
  readonly title?: string;
  readonly workspace?: string;
  readonly cwd?: string;
  readonly place?: { readonly machine?: string; readonly label?: string; readonly folder?: string };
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
  /** The title is one the user gave it. */
  readonly named?: boolean;
  /** The agent's mark, as SVG text. */
  readonly icon?: string;
  readonly state: ItemState;
  readonly since: number;
  readonly cwd?: string;
  readonly place?: { readonly machine?: string; readonly label?: string; readonly folder?: string };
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
  /** What git says, or null while the Git review add-on cannot be asked. */
  readonly git: GitIn | null;
  /** The agents the Git review add-on asked to review, each in a chat of its own. */
  readonly reviewers?: readonly ReviewerIn[];
}

/** A reviewer as the Git review add-on's `reviewers` gives it. */
export interface ReviewerIn {
  readonly id: string;
  readonly pane: string;
  readonly agent: string;
  readonly label: string;
  readonly title: string;
  readonly source: string | null;
  readonly state: "work" | "done" | "failed";
  readonly findings: number;
  readonly first?: string;
}

/** A reviewer as a row says it. */
function reviewerItem(reviewer: ReviewerIn): ReviewerItem {
  const { tile, kindLabel } = tileOf({ agent: reviewer.agent, label: reviewer.label });
  return {
    key: reviewer.id,
    title: reviewer.title,
    tile,
    kindLabel,
    state: reviewer.state,
    findings: reviewer.findings,
    ...(reviewer.first === undefined ? {} : { first: reviewer.first }),
    pane: reviewer.pane,
  };
}

/** A repository's state as the Git review add-on's `status` gives it. */
export interface RepoIn {
  /** The folder it was asked for. */
  readonly place: Place;
  readonly root: string;
  readonly branch: string | null;
  readonly ahead: number;
  readonly behind: number;
  readonly dirty: number;
  readonly worktrees: readonly { readonly path: string; readonly branch: string | null; readonly main: boolean }[];
  readonly blocked?: { readonly label: string; readonly code?: string; readonly machine?: string };
}

/** What a press on a blocked repository's lock can do, from why git can't run there. */
function blockedOf(blocked: NonNullable<RepoIn["blocked"]>): Blocked {
  const fix = blocked.code === "git.not-allowed" ? "allow" : blocked.code === "git.sign-in" ? "sign-in" : undefined;
  return {
    label: blocked.label,
    ...(fix === undefined || blocked.machine === undefined ? {} : { machine: blocked.machine, fix }),
  };
}

/** A branch's open pull request, as its `pull` gives it. */
export interface PullIn {
  readonly place: Place;
  readonly branch: string;
  readonly number: number;
  readonly url: string;
}

/** What the Git review add-on said. */
export interface GitIn {
  readonly repos: readonly RepoIn[];
  readonly pulls: readonly PullIn[];
}

/** A path as it is compared: forward slashes, no slash at its end, and a drive's case let go. */
export function samePath(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  const tidy = slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
  return /^[a-z]:/i.test(tidy) ? tidy.toLowerCase() : tidy;
}

/** Whether a folder is a folder, or one inside it. */
export function inside(folder: string, parent: string): boolean {
  const a = samePath(folder);
  const b = samePath(parent);
  return a === b || a.startsWith(b.endsWith("/") ? b : `${b}/`);
}

/** What tells a folder of one machine from the same path on another. */
export function placeKey(place: Place): string {
  return `${place.machine ?? ""}\n${samePath(place.root)}`;
}

/** A pull request's key: the repository's and the branch's. */
function pullKey(place: Place, branch: string): string {
  return `${placeKey(place)}\n${branch}`;
}

/** The folder of a server's shown session: where the first of its terminals that says one is. */
function serverPlace(sessions: readonly SessionIn[]): Place | undefined {
  for (const session of sessions) {
    if (session.exited || session.workspace !== undefined) continue;
    const machine = session.place?.machine;
    const folder = session.place?.folder;
    if (machine !== undefined && machine !== "" && folder !== undefined && folder !== "") return { machine, root: folder };
  }
  return undefined;
}

/** The folders git is to be asked about: each open workspace's, and a server's shown session's, once. */
export function placesOf(told: Told): Place[] {
  const found = new Map<string, Place>();
  for (const workspace of told.workspaces) {
    const place = workspacePlace(workspace);
    if (place !== undefined && (workspace.open || workspace.holds)) found.set(placeKey(place), place);
  }
  const shown = told.hosts.some((host) => host.kind === "rex" && host.sessions?.some((one) => one.shown));
  const there = shown ? serverPlace(told.sessions) : undefined;
  if (there !== undefined) found.set(placeKey(there), there);
  return [...found.values()];
}

/** A workspace's folder, on the machine its terminals start on. */
function workspacePlace(workspace: WorkspaceIn): Place | undefined {
  if (typeof workspace.root !== "string" || workspace.root === "") return undefined;
  const machine = typeof workspace.host === "string" && workspace.host !== "" ? workspace.host : undefined;
  return machine === undefined ? { root: workspace.root } : { machine, root: workspace.root };
}

/** The branches whose pull requests are to be asked for: each repository's own and its worktrees'. */
export function pullsOf(repos: readonly RepoIn[]): (Place & { branch: string })[] {
  const found = new Map<string, Place & { branch: string }>();
  for (const repo of repos) {
    if (repo.blocked !== undefined) continue;
    const at = repoPlace(repo.place, repo.root);
    for (const branch of [repo.branch, ...repo.worktrees.map((tree) => tree.branch)]) {
      if (branch === null || branch === "") continue;
      found.set(pullKey(at, branch), { ...at, branch });
    }
  }
  return [...found.values()];
}

/** A repository's top folder, on the machine of the place it was found from. */
function repoPlace(place: Place, root: string): Place {
  return place.machine === undefined ? { root } : { machine: place.machine, root };
}

/** What git says of the repository a place is in, and its worktrees, with their pull requests. */
function gitOf(place: Place | undefined, git: GitIn | null): { git?: GitState; trees: Tree[] } {
  if (place === undefined || git === null) return { trees: [] };
  const repo = git.repos.find((one) => placeKey(one.place) === placeKey(place));
  if (repo === undefined) return { trees: [] };
  if (repo.blocked !== undefined) {
    return { git: { branch: null, dirty: 0, up: 0, down: 0, blocked: blockedOf(repo.blocked) }, trees: [] };
  }
  const at = repoPlace(place, repo.root);
  const pulls = new Map(git.pulls.map((one) => [pullKey(one.place, one.branch), { number: one.number, url: one.url }]));
  const pullOf = (branch: string | null): Pull | undefined => (branch === null ? undefined : pulls.get(pullKey(at, branch)));
  const pr = pullOf(repo.branch);
  return {
    git: { branch: repo.branch, dirty: repo.dirty, up: repo.ahead, down: repo.behind, ...(pr === undefined ? {} : { pr }) },
    trees: repo.worktrees
      .filter((tree) => !tree.main)
      .map((tree) => {
        const treePr = pullOf(tree.branch);
        return { key: tree.path, path: tree.path, branch: tree.branch, ...(treePr === undefined ? {} : { pr: treePr }), items: [] };
      }),
  };
}

/** Puts each item whose folder is in a worktree under it, the deepest worktree first. */
function intoTrees(items: Item[], trees: Tree[]): { items: Item[]; trees: Tree[] } {
  if (trees.length === 0) return { items, trees };
  const deepest = [...trees].sort((a, b) => samePath(b.path).length - samePath(a.path).length);
  const under = new Map<string, Item[]>(trees.map((tree) => [tree.key, []]));
  const left: Item[] = [];
  for (const item of items) {
    const cwd = item.cwd;
    const tree = cwd === undefined ? undefined : deepest.find((one) => inside(cwd, one.path));
    if (tree === undefined) left.push(item);
    else under.get(tree.key)?.push(item);
  }
  return { items: left, trees: trees.map((tree) => ({ ...tree, items: under.get(tree.key) ?? [] })) };
}

/** The folder a session or an agent is in, as an item keeps it. */
function folderOf(of: { readonly cwd?: string; readonly place?: { readonly folder?: string } }): { cwd?: string } {
  const folder = of.place?.folder ?? of.cwd;
  return folder === undefined || folder === "" ? {} : { cwd: folder };
}

/** How an agent is marked, and what the mark is called. */
export function tileOf(agent: Pick<AgentIn, "agent" | "provider" | "label">): { tile: Tile; kindLabel: string } {
  if (agent.provider === "ollama" || agent.agent === "qwen") return { tile: "local", kindLabel: "Local model" };
  if (agent.agent === "claude") return { tile: "claude", kindLabel: "Claude Code" };
  if (agent.agent === "codex") return { tile: "codex", kindLabel: "Codex" };
  if (agent.agent === "opencode") return { tile: "opencode", kindLabel: "OpenCode" };
  if (agent.agent === "pi") return { tile: "pi", kindLabel: "Pi" };
  // An agent on another machine is named with it: the mark is the agent's alone.
  return { tile: "other", kindLabel: agent.label.replace(/ on .*$/, "") };
}

/** What a row is called from what its session says, named by its program where it says a path. */
function titled(said: string | undefined, fallback: string): string {
  const text = said?.trim() ?? "";
  if (text === "") return fallback;
  return /^(?:[a-z]:)?[\\/][^\s]*$/i.test(text) ? programName(text) : text;
}

function marked(icon: unknown): { mark?: string } {
  const mark = markOf(icon);
  return mark === undefined ? {} : { mark };
}

/** An agent as a row of the list. */
function agentItem(agent: AgentIn): Item {
  return {
    key: agent.key,
    type: "agent",
    title: titled(agent.title, agent.label),
    ...(agent.named === true ? { named: true } : {}),
    ...marked(agent.icon),
    state: agent.state,
    since: agent.since,
    pane: agent.pane,
    ...folderOf(agent),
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
      return "reconnecting…";
    case "failed":
      return "offline";
    case "idle":
      return "Rex";
  }
}

/** How a machine is reached, as its row shows it. */
export function stateOf(host: HostIn): HostState {
  // A distribution no session is in yet is there all the same.
  if (host.kind === "wsl") return host.state === "idle" ? "idle" : "up";
  if (host.kind !== "rex") return "up";
  switch (host.state) {
    case "connected":
      return "up";
    case "connecting":
      return "connecting";
    case "waiting":
      return "waiting";
    case "failed":
      return "offline";
    case "idle":
      return "idle";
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
    ...folderOf(session),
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
  // A reviewer's chat is listed under what it reviews, not as an agent of its own.
  const reviewers = told.reviewers ?? [];
  const reviewing = new Set(reviewers.map((one) => one.pane));
  for (const agent of agents) {
    if (reviewing.has(agent.pane)) continue;
    const workspace = paneWorkspace.get(agent.pane);
    if (workspace !== undefined) put(workspace, agentItem(agent));
    else onServer.push(agentItem(agent));
  }
  /** Reviewers of no one session's changes, by the workspace their chat is in. */
  const spaceReviewers = new Map<string, ReviewerItem[]>();
  for (const reviewer of reviewers) {
    const owner = reviewer.source?.split("#")[0];
    let placed = false;
    for (const items of [...byWorkspace.values(), onServer]) {
      const at = owner === undefined ? -1 : items.findIndex((item) => item.key === owner);
      const item = items[at];
      if (item === undefined) continue;
      items[at] = { ...item, reviewers: [...(item.reviewers ?? []), reviewerItem(reviewer)] };
      placed = true;
      break;
    }
    if (placed) continue;
    const workspace = paneWorkspace.get(reviewer.pane);
    if (workspace === undefined) continue;
    spaceReviewers.set(workspace, [...(spaceReviewers.get(workspace) ?? []), reviewerItem(reviewer)]);
  }
  // With no window that has the keyboard, the workspace the application calls current
  // is the one in use.
  const inUse = told.focus?.workspace ?? told.workspaces.find((one) => one.current)?.name;
  const spaceOf = (workspace: WorkspaceIn): Space => {
    const open = workspace.open || workspace.holds;
    const place = workspacePlace(workspace);
    const found = gitOf(open ? place : undefined, told.git);
    const placed = intoTrees(open ? inOrder(byWorkspace.get(workspace.name) ?? []) : [], found.trees);
    return {
      key: `local:${workspace.name}`,
      name: workspace.name,
      letter: letterOf(workspace.name),
      tint: tintOf(workspace.name),
      open,
      current: open && workspace.name === inUse,
      ...(workspace.holds ? { holds: true } : {}),
      ...(place === undefined ? {} : { place }),
      ...(found.git === undefined ? {} : { git: found.git }),
      items: placed.items,
      trees: placed.trees,
      ...(open && spaceReviewers.has(workspace.name) ? { reviewers: spaceReviewers.get(workspace.name) ?? [] } : {}),
    };
  };
  // A workspace whose terminals start in a distribution is listed under it; one of a host
  // that is not listed, under this machine.
  const listed = new Set(told.hosts.filter((host) => host.kind === "wsl").map((host) => host.id));
  const hostOf = (workspace: WorkspaceIn): string | undefined =>
    typeof workspace.host === "string" && listed.has(workspace.host) ? workspace.host : undefined;
  const local: Space[] = told.workspaces.filter((workspace) => hostOf(workspace) === undefined).map(spaceOf);
  return told.hosts.map((host) => {
    if (host.kind === "local") {
      return { id: host.id, kind: host.kind, label: host.label, meta: metaOf(host), state: "up", adds: true, spaces: local };
    }
    if (host.kind === "wsl") {
      const spaces = told.workspaces.filter((workspace) => hostOf(workspace) === host.id).map(spaceOf);
      return { id: host.id, kind: host.kind, label: host.label, meta: metaOf(host), state: stateOf(host), adds: true, spaces };
    }
    const spaces: Space[] = (host.sessions ?? []).map((session) => {
      const place = session.shown && host.kind === "rex" ? serverPlace(told.sessions) : undefined;
      const found = gitOf(place, told.git);
      const placed = intoTrees(session.shown ? inOrder(onServer.splice(0)) : [], found.trees);
      return {
        key: `${host.id}:${session.id}`,
        name: session.name,
        letter: letterOf(session.name),
        tint: tintOf(session.name),
        open: session.shown,
        current: session.shown,
        rex: { host: host.id, session: session.id },
        ...(place === undefined ? {} : { place }),
        ...(found.git === undefined ? {} : { git: found.git }),
        items: placed.items,
        trees: placed.trees,
      };
    });
    return {
      id: host.id,
      kind: host.kind,
      label: host.label,
      meta: metaOf(host),
      state: stateOf(host),
      ...(host.reason === undefined || host.reason === "" ? {} : { reason: host.reason }),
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
  const position = read["position"];
  return {
    position: position === "right" || position === "hidden" ? position : DEFAULT_SETTINGS.position,
    layout: read["layout"] === "split" ? "split" : DEFAULT_SETTINGS.layout,
    detail: DETAILS.includes(detail as Detail) ? (detail as Detail) : DEFAULT_SETTINGS.detail,
    density: read["density"] === "compact" ? "compact" : DEFAULT_SETTINGS.density,
    overrides,
    terminals: read["terminals"] === true,
  };
}
