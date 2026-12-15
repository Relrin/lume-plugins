/** What the plugin's code and its view say to each other, written once for both. */

/** The calls the view makes of the plugin's code, by name. */
export const CALLS = {
  snapshot: "snapshot",
  activate: "activate",
  openWorkspace: "open-workspace",
  showRex: "show-rex",
  openFolder: "open-folder",
  emptyWorkspace: "empty-workspace",
  newTerminal: "new-terminal",
  newSession: "new-session",
  /**
   * A press on a workspace's "+": a terminal is opened at once, unless an agent could open
   * there too. Then nothing is opened, and the answer is what the "+" offers.
   */
  add: "add",
  pin: "pin",
  /** An agent session named by the user, or given its agent's name again. */
  renameSession: "rename-session",
  openUrl: "open-url",
  reviewSession: "review-session",
  openFinding: "open-finding",
  /** A server that is not reached, reached again. */
  connectHost: "connect-host",
  /** Git let run on a machine: by allowing it there, or by signing in. */
  unblockGit: "unblock-git",
  /** The settings page: the settings as they are, and one of them set. */
  settings: "settings",
  setSetting: "set-setting",
  /** A workspace's menu: renamed, given a colour, closed, deleted. */
  renameWorkspace: "rename-workspace",
  spaceColour: "space-colour",
  closeWorkspace: "close-workspace",
  deleteWorkspace: "delete-workspace",
} as const;

/** The events the plugin's code sends its view. */
export const EVENTS = { snapshot: "snapshot", problem: "problem", settings: "settings" } as const;

/** The plugin's views, by the names the manifest gives them. */
export const VIEWS = { sidebar: "sidebar", settings: "settings" } as const;

/** How a machine is reached. */
export type HostKind = "local" | "rex" | "ssh" | "wsl";

/** How much the rows say. */
export type Detail = "detailed" | "balanced" | "minimal";

/** The switches a detail preset sets. */
export interface Flags {
  /** The branch name and a row per worktree. */
  readonly branch: boolean;
  /** Uncommitted changes, commits to push and to pull. */
  readonly git: boolean;
  /** The pull request's number. */
  readonly pr: boolean;
  /** How long each item has been in its state. */
  readonly time: boolean;
  /** Subagents under the agent that started them. */
  readonly subs: boolean;
  /** Done and idle items folded into one row. */
  readonly quiet: boolean;
}

export const FLAG_KEYS = ["branch", "git", "pr", "time", "subs", "quiet"] as const;

export const PRESETS: Readonly<Record<Detail, Flags>> = {
  detailed: { branch: true, git: true, pr: true, time: true, subs: true, quiet: false },
  balanced: { branch: false, git: true, pr: true, time: true, subs: true, quiet: true },
  minimal: { branch: false, git: false, pr: false, time: false, subs: false, quiet: true },
};

/** The add-on git is asked of, and its services and event. */
export const GIT = {
  plugin: "addons.git-review",
  status: "status",
  pull: "pull",
  reviewState: "review.state",
  reviewOpen: "review.open",
  reviewers: "reviewers",
  unblock: "machine.unblock",
  /** The event that says how the review stands changed. */
  review: "review",
} as const;

/** How the review of each agent session stands, as the Git review add-on says. */
export interface Review {
  /** Whether the review is open: a press on a session with changes filters it. */
  readonly open: boolean;
  /** The session the review is filtered to, by its key. */
  readonly filter: string | null;
  /** Each session's and subagent's changed files and how many are still to review, by key. */
  readonly sessions: Readonly<Record<string, { readonly files: number; readonly open: number }>>;
}

/** A subagent's key among every session's, as the Git review add-on names it. */
export function subKey(session: string, sub: string): string {
  return `${session}#${sub}`;
}

/** How often git is asked while the sidebar is open, and while it is not. */
export const GIT_OPEN_MS = 2000;
export const GIT_HIDDEN_MS = 10_000;
/** How often pull requests are asked for, where no branch changed. */
export const PULL_MS = 60_000;

/** The add-on the agents are asked of, and its service and event. */
export const AGENTS = {
  plugin: "addons.coding-agents",
  sessions: "sessions",
  start: "start",
  starts: "starts",
  rename: "rename",
} as const;

/** How an agent's new session is shown: as a chat, or in a terminal that runs its program. */
export type NewForm = "chat" | "terminal";

/** An agent a new session in a workspace can be, in one of its forms, as Coding agents says. */
export interface NewChoice {
  readonly agent: string;
  /** The profile new sessions use there, where it is this agent's. */
  readonly profile?: string;
  readonly label: string;
  readonly form: NewForm;
  /** Its mark, as its rows have it. */
  readonly tile: Tile;
  /** The agent's own mark as Coding agents draws it, as SVG text whose `currentColor` is the text's. */
  readonly icon?: string;
}

/** The most of an agent's mark that is drawn: a mark is a small drawing. */
const ICON_MAX = 32 * 1024;

/**
 * An agent's mark as Coding agents gave it, where it is one that is drawn: SVG text of a
 * small size. A mark is only ever drawn as a picture, never put into the page as markup.
 */
export function markOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length <= ICON_MAX && /^<svg[\s>]/.test(value) ? value : undefined;
}

/** What a workspace's "+" offers once agents could open there: a terminal, and each of them. */
export interface AddAnswer {
  readonly choices: readonly NewChoice[];
}

/** Where the sidebar is, in every window. */
export type Position = "left" | "right" | "hidden";

/** The sidebar's settings, as the configuration has them. */
export interface Settings {
  readonly position: Position;
  readonly layout: "tabs" | "split";
  readonly detail: Detail;
  readonly density: "compact" | "comfortable";
  /** Switches set apart from the preset. */
  readonly overrides: Partial<Flags>;
  /** Whether plain terminals are listed under their workspace. */
  readonly terminals: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  position: "left",
  layout: "tabs",
  detail: "balanced",
  density: "comfortable",
  overrides: {},
  terminals: false,
};

/** What the switches are, with the preset's word and the overrides put together. */
export function flagsOf(settings: Settings): Flags {
  return { ...PRESETS[settings.detail], ...settings.overrides };
}

/** The settings the configuration holds, by their keys there. */
export const SETTING_KEYS = ["position", "layout", "detail", "density", "overrides", "terminals"] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

/** The preset whose switches are those given; null when they match none (the page's "custom"). */
export function presetOf(flags: Flags): Detail | null {
  for (const detail of ["detailed", "balanced", "minimal"] as const) {
    if (FLAG_KEYS.every((key) => PRESETS[detail][key] === flags[key])) return detail;
  }
  return null;
}

/**
 * The overrides once one switch is flipped: kept only where it differs from the preset,
 * so that a switch put back to the preset's value leaves no override.
 */
export function overridesWith(settings: Settings, key: keyof Flags, on: boolean): Partial<Flags> {
  const next: Partial<Record<keyof Flags, boolean>> = {};
  for (const one of FLAG_KEYS) {
    const value = one === key ? on : settings.overrides[one];
    if (value !== undefined && value !== PRESETS[settings.detail][one]) next[one] = value;
  }
  return next;
}

/** Where a session of the list is in its life. */
export type ItemState = "wait" | "work" | "done" | "idle";

/** The order the states are listed in: what needs the user first. */
export const STATES: readonly ItemState[] = ["wait", "work", "done", "idle"];

/** How an agent's row is marked: by the agent, where the sidebar has a mark for it. */
export type Tile = "claude" | "codex" | "opencode" | "pi" | "local" | "other";

/** A subagent an agent started. */
export interface Sub {
  readonly key: string;
  readonly title: string;
  readonly state: ItemState;
  /** When it came to its state, in milliseconds since 1970. */
  readonly since: number;
}

/** Something that runs in a workspace: a plain terminal, or an agent. */
export interface Item {
  /** What it is known by across restarts of the view: its session, or the agent session's key. */
  readonly key: string;
  readonly type: "term" | "agent";
  readonly title: string;
  /** For an agent: the title is one the user gave it. */
  readonly named?: boolean;
  /** For an agent: its own mark, as SVG text whose `currentColor` is the text's, where it has one. */
  readonly mark?: string;
  /** The machine it runs on, when that is not the workspace's own. */
  readonly sub?: string;
  /** The pane that shows it, if one does. */
  readonly pane?: string;
  /** The folder it is in, where that is known: which worktree it is listed under. */
  readonly cwd?: string;
  readonly state: ItemState;
  /** When it came to its state, in milliseconds since 1970, where that is known. */
  readonly since?: number;
  /** For an agent: its mark, and the agent's name the mark stands for. */
  readonly tile?: Tile;
  readonly kindLabel?: string;
  readonly subs: readonly Sub[];
  /** The agents asked to review this one's changes. */
  readonly reviewers?: readonly ReviewerItem[];
}

/** An agent asked to review some files, in a chat of its own, as a row says it. */
export interface ReviewerItem {
  /** The review's own id. */
  readonly key: string;
  /** "Review: …". */
  readonly title: string;
  readonly tile: Tile;
  readonly kindLabel: string;
  readonly state: "work" | "done" | "failed";
  readonly findings: number;
  /** The file of its first finding, which a press shows. */
  readonly first?: string;
  /** The pane of its chat. */
  readonly pane: string;
}

/** A folder of a machine: this one where `machine` is left out. */
export interface Place {
  readonly machine?: string;
  readonly root: string;
}

/** A branch's open pull request. */
export interface Pull {
  readonly number: number;
  readonly url: string;
}

/** What git says of a workspace's repository. */
export interface GitState {
  readonly branch: string | null;
  /** How many files have changes. */
  readonly dirty: number;
  /** Commits to push, and to pull. */
  readonly up: number;
  readonly down: number;
  readonly pr?: Pull;
  /** Where git can't run on the workspace's machine. */
  readonly blocked?: Blocked;
}

/** Why git can't run on a machine, and what a press can do about it. */
export interface Blocked {
  /** What to call the machine. */
  readonly label: string;
  /** The machine, where a press can let git run on it. */
  readonly machine?: string;
  /** What a press does: asks to allow git there, or to sign in. Neither where it can do nothing. */
  readonly fix?: "allow" | "sign-in";
}

/**
 * How a machine is reached now. Every machine but a Rex server is `up`. A server that was
 * lost is `waiting` while the application reaches it again by itself, and `offline` once
 * it gave up; `idle` is one nothing asked to reach yet.
 */
export type HostState = "up" | "connecting" | "waiting" | "offline" | "idle";

/** A worktree of a workspace's repository, other than its own folder, with what runs in it. */
export interface Tree {
  /** Its folder, which is unique. */
  readonly key: string;
  readonly path: string;
  readonly branch: string | null;
  readonly pr?: Pull;
  readonly items: readonly Item[];
}

/** The theme's colours a workspace's letter can be given, by name, in the order of a rainbow. */
export const COLOURS = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
export type ThemeColour = (typeof COLOURS)[number];

/** A colour given to a workspace: one of the theme's, or the user's own as `#rrggbb`. */
export type Colour = ThemeColour | `#${string}`;

export const COLOUR_LABELS: Readonly<Record<ThemeColour, string>> = {
  red: "Red",
  orange: "Orange",
  yellow: "Yellow",
  green: "Green",
  blue: "Blue",
  purple: "Purple",
};

export function isThemeColour(value: unknown): value is ThemeColour {
  return typeof value === "string" && (COLOURS as readonly string[]).includes(value);
}

/** Whether it is a colour a workspace can be given; an own colour is `#rrggbb` in small letters. */
export function isColour(value: unknown): value is Colour {
  return isThemeColour(value) || (typeof value === "string" && /^#[0-9a-f]{6}$/.test(value));
}

/** A workspace of a machine: a local one, or a Rex server's session. */
export interface Space {
  /** Unique across machines. */
  readonly key: string;
  readonly name: string;
  readonly letter: string;
  /** Which of the five tints it is drawn in. */
  readonly tint: number;
  /** Whether its tabs are in the windows: a closed one is opened when chosen. */
  readonly open: boolean;
  /** Whether it is the one in use. */
  readonly current: boolean;
  /** Whether its file holds the windows: it is closed with them, and cannot be closed or deleted alone. */
  readonly holds?: boolean;
  /** For a Rex server's session: which server, and which session. */
  readonly rex?: { readonly host: string; readonly session: string };
  /** The folder git is asked about, where one is known. */
  readonly place?: Place;
  /** What git says of it, once the Git review add-on said. */
  readonly git?: GitState;
  readonly items: readonly Item[];
  /** Its repository's other worktrees, each with the items whose folder is in it. */
  readonly trees?: readonly Tree[];
  /** Reviewers of the workspace's changes that review no one session's. */
  readonly reviewers?: readonly ReviewerItem[];
}

/** A machine, with its workspaces. */
export interface Host {
  readonly id: string;
  readonly kind: HostKind;
  readonly label: string;
  /** The text at the right of its row: "local", "Rex · 12 ms", "offline"… */
  readonly meta: string;
  readonly state: HostState;
  /** Why it is not reached, where the application says. */
  readonly reason?: string;
  /** Whether workspaces can be added on it from the sidebar. */
  readonly adds: boolean;
  readonly spaces: readonly Space[];
}

/** The pane with the keyboard, as the code was told of it. */
export interface Focus {
  readonly pane: string;
  readonly workspace?: string;
  readonly session?: string;
}

/** Everything the view draws, as the plugin's code keeps it. */
export interface Snapshot {
  /** Grows with each change; a view keeps the newest it has heard. */
  readonly revision: number;
  readonly hosts: readonly Host[];
  readonly focus: Focus | null;
  /** The keys of the pinned items. */
  readonly pinned: readonly string[];
  /** The colours the user gave workspaces, by the workspace's key; the others have their tint. */
  readonly colours: Readonly<Record<string, Colour>>;
  readonly settings: Settings;
  /** Whether agents are listed: `missing` while the Coding agents add-on is not there to ask. */
  readonly agents: "on" | "missing";
  /** Whether git is shown: `missing` while the Git review add-on is not there to ask. */
  readonly git: "on" | "missing";
  /** How the review by session stands, where the Git review add-on says. */
  readonly review?: Review | null;
}
