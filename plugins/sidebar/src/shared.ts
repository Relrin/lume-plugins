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
  pin: "pin",
} as const;

/** The events the plugin's code sends its view. */
export const EVENTS = { snapshot: "snapshot", problem: "problem" } as const;

/** The plugin's views, by the names the manifest gives them. */
export const VIEWS = { sidebar: "sidebar" } as const;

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

/** The sidebar's settings, as the configuration has them. */
export interface Settings {
  readonly layout: "tabs" | "split";
  readonly detail: Detail;
  readonly density: "compact" | "comfortable";
  /** Switches set apart from the preset. */
  readonly overrides: Partial<Flags>;
  /** Whether plain terminals are listed under their workspace. */
  readonly terminals: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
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

/** Where a session of the list is in its life. */
export type ItemState = "wait" | "work" | "done" | "idle";

/** Something that runs in a workspace: a terminal, for now. */
export interface Item {
  /** What it is known by across restarts of the view: its session. */
  readonly key: string;
  readonly type: "term";
  readonly title: string;
  /** The machine it runs on, when that is not the workspace's own. */
  readonly sub?: string;
  /** The pane that shows it, if one does. */
  readonly pane?: string;
  readonly state: ItemState;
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
  /** For a Rex server's session: which server, and which session. */
  readonly rex?: { readonly host: string; readonly session: string };
  readonly items: readonly Item[];
}

/** A machine, with its workspaces. */
export interface Host {
  readonly id: string;
  readonly kind: HostKind;
  readonly label: string;
  /** The text at the right of its row: "local", "Rex · 12 ms", "offline"… */
  readonly meta: string;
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
  readonly settings: Settings;
}
