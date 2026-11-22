/**
 * What the plugin's code and its views share: the names they call each other by, the
 * shape of a conversation as it is shown, the settings, and the plugin's own kinds of
 * failure.
 */

/** The plugin's views, by the names its manifest gives them. */
export const VIEWS = { chat: "chat", settings: "settings" } as const;

/** The calls a view makes of the plugin's code. */
export const CALLS = {
  /** A chat view starts or comes back: gives the whole conversation as it stands. */
  open: "chat.open",
  send: "chat.send",
  cancel: "chat.cancel",
  /** Answers an agent's question about a tool it wants to use. */
  permit: "chat.permit",
  setMode: "chat.set-mode",
  setModel: "chat.set-model",
  setEffort: "chat.set-effort",
  /** Sets one of the agent's other options, by its id. */
  setOption: "chat.set-option",
  /** Signs in to the agent by one of the ways it named. */
  signIn: "chat.sign-in",
  /** Starts over with another agent or profile in the same view. */
  choose: "chat.choose",
  /** Starts the conversation again from nothing. */
  restart: "chat.restart",
  toTerminal: "chat.to-terminal",
  files: "files.search",
  copy: "copy",
  openPath: "open",
  openSettings: "settings.open",
  settingsGet: "settings.get",
  settingsSet: "settings.set",
  /** Asks to be allowed to run the program of an agent the user added. */
  allow: "settings.allow",
} as const;

/** The events the plugin's code sends its views. */
export const EVENTS = {
  /** Changes to one conversation, in order. */
  chat: "chat",
  /** The settings changed, or which agents were found. */
  settings: "settings",
} as const;

/** The plugin's own kinds of failure, as a view finds them on the error it catches. */
export const ERRORS = {
  /** The agent's program, or the program that speaks for it, is not on this machine. */
  notInstalled: "agents.not-installed",
  /** The plugin may not run that program yet. */
  notAllowed: "agents.not-allowed",
  /** The agent said something that is not the protocol, or stopped. */
  protocol: "agents.protocol",
  /** A turn is under way. */
  busy: "agents.busy",
  noSession: "agents.no-session",
  /** No coding agent runs in that pane. */
  notRunning: "agents.not-running",
  noFolder: "agents.no-folder",
  /** The agent wants the user to sign in to it first. */
  signIn: "agents.sign-in",
  unknown: "agents.unknown",
} as const;

// ---------------------------------------------------------------------------------
// Agents, profiles and defaults
// ---------------------------------------------------------------------------------

/** A program and the arguments it is always given. */
export interface Command {
  readonly program: string;
  readonly args: readonly string[];
}

/** A coding agent: a program with a terminal interface, and a way to talk to it. */
export interface AgentDef {
  readonly id: string;
  readonly label: string;
  /** The agent's own program, as it is run in a terminal. */
  readonly tui: Command;
  /** The program that speaks the Agent Client Protocol for it; none if it has none. */
  readonly acp: Command | null;
  /** Other names the protocol program has had, tried when the first is not found. */
  readonly acpFallbacks?: readonly string[];
  /**
   * The arguments that have the terminal program go on with a conversation, with
   * `{session}` where its id goes; empty where the agent cannot.
   */
  readonly resume: readonly string[];
  /** How the missing piece is installed, as a line to show. */
  readonly install?: string;
  /** Whether the user added it. */
  readonly custom?: boolean;
  /** Variables added to the environment of the agent's programs. Kept as plain text. */
  readonly env?: Readonly<Record<string, string>>;
}

/** What the user changed of an agent that is built in. */
export interface AgentOverride {
  readonly enabled?: boolean;
  readonly tui?: Command;
  readonly acp?: Command | null;
  readonly resume?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export type ViewKind = "ui" | "terminal";

/** Settings the user uses together, under a name. */
export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly agent: string;
  readonly model?: string;
  readonly mode?: string;
  readonly view?: ViewKind;
  readonly notes?: string;
}

export interface Defaults {
  /** The agent a new conversation is with. */
  readonly agent?: string;
  /** The profile a new conversation starts from; it wins over `agent`. */
  readonly profile?: string;
  readonly view?: ViewKind;
}

/** What one workspace sets over the user's own. */
export interface WorkspaceConfig {
  readonly defaults?: Defaults;
  /** Agents turned off or on for this workspace alone. */
  readonly enabled?: Readonly<Record<string, boolean>>;
}

/** Everything the plugin keeps of the user's choices. */
export interface Config {
  readonly agents: Readonly<Record<string, AgentOverride>>;
  readonly custom: readonly AgentDef[];
  readonly profiles: readonly Profile[];
  readonly defaults: Defaults;
  /** By the workspace's root folder, or its name where it has none. */
  readonly workspaces: Readonly<Record<string, WorkspaceConfig>>;
}

export const EMPTY_CONFIG: Config = {
  agents: {},
  custom: [],
  profiles: [],
  defaults: {},
  workspaces: {},
};

/** Whether an agent's programs are on this machine. */
export interface Found {
  readonly tui: boolean;
  readonly acp: boolean;
  /** The plugin has not been allowed to run the program, so it cannot tell. */
  readonly unknown?: boolean;
}

/** An agent as the views list it. */
export interface AgentRow {
  readonly agent: AgentDef;
  /** As built in, where the user changed it. */
  readonly original?: AgentDef;
  readonly enabled: boolean;
  /** Whether this workspace turned it on or off itself. */
  readonly enabledHere?: boolean;
  readonly found: Found;
}

/** What the settings view shows. */
export interface SettingsSnapshot {
  readonly config: Config;
  readonly agents: readonly AgentRow[];
  readonly workspace: { readonly key: string; readonly name: string; readonly root?: string };
  /** What a new conversation would use here, with everything applied. */
  readonly resolved: { readonly agent?: string; readonly profile?: string; readonly view: ViewKind };
}

// ---------------------------------------------------------------------------------
// A conversation, as it is shown
// ---------------------------------------------------------------------------------

/** Something sent along with a message. */
export interface Attachment {
  readonly kind: "file" | "image";
  readonly name: string;
  /** A file of the workspace, by its path from the root. */
  readonly path?: string;
  /** An image, as base64, and its type. */
  readonly data?: string;
  readonly mime?: string;
  readonly meta?: string;
}

/** A piece of what a tool took or gave. */
export type ToolPart =
  | { readonly p: "text"; readonly text: string }
  | { readonly p: "diff"; readonly path: string; readonly oldText: string | null; readonly newText: string }
  | { readonly p: "image"; readonly data: string; readonly mime: string }
  | { readonly p: "terminal"; readonly id: string };

export type ToolStatus = "pending" | "run" | "ok" | "fail";

/** The protocol's kinds of tool, which say how a tool is shown. */
export type ToolKind =
  | "read"
  | "edit"
  | "delete"
  | "move"
  | "search"
  | "execute"
  | "think"
  | "fetch"
  | "switch_mode"
  | "other";

export interface PermOption {
  readonly id: string;
  readonly name: string;
  /** `allow_once`, `allow_always`, `reject_once`, `reject_always`, or the agent's own. */
  readonly kind: string;
}

export interface PlanEntry {
  readonly content: string;
  readonly status: "pending" | "in_progress" | "completed";
  readonly priority?: string;
}

/** One thing in a conversation. Blocks are shown in the order of their ids' arrival. */
export type Block =
  | { readonly id: string; readonly t: "user"; readonly text: string; readonly atts?: readonly Attachment[] }
  | { readonly id: string; readonly t: "text"; readonly md: string; readonly streaming?: boolean }
  | {
      readonly id: string;
      readonly t: "think";
      readonly text: string;
      readonly streaming?: boolean;
      readonly ms?: number;
    }
  | {
      readonly id: string;
      readonly t: "tool";
      readonly title: string;
      readonly kind: ToolKind;
      readonly status: ToolStatus;
      readonly locations: readonly { readonly path: string; readonly line?: number }[];
      readonly parts: readonly ToolPart[];
      readonly ms?: number;
      /** What the tool was given, as the agent sent it, for what the title leaves out. */
      readonly input?: string;
    }
  | {
      readonly id: string;
      readonly t: "perm";
      readonly title: string;
      readonly kind: ToolKind;
      readonly parts: readonly ToolPart[];
      readonly locations: readonly { readonly path: string; readonly line?: number }[];
      readonly options: readonly PermOption[];
      /** The option that was chosen, once one was. */
      readonly chosen?: string;
      readonly cancelled?: boolean;
    }
  | { readonly id: string; readonly t: "plan"; readonly entries: readonly PlanEntry[] }
  | { readonly id: string; readonly t: "note"; readonly text: string; readonly tone?: "info" | "warn" | "error" };

export interface Mode {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

export interface Model {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
}

/** An option of the agent's own, beside its mode, model and effort. */
export interface AgentOption {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** One of a list of values, or on and off. */
  readonly type: "select" | "boolean";
  readonly value: string | boolean;
  /** The values of a `select`. */
  readonly choices?: readonly Mode[];
  /** What the agent says the option is about, where it says: `model_config` goes with the model. */
  readonly category?: string;
}

/** A way to sign in to an agent, as a chat offers it. */
export interface SignInMethod {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** `agent`: the agent does it when asked. `terminal`: its program is run in a terminal. */
  readonly kind: "agent" | "terminal";
  /** What a `terminal` way runs, as one line. */
  readonly runs?: string;
  /** The variables it sets for that program, by name. */
  readonly sets?: readonly string[];
  /** The variables it asked for that are not set, by name. */
  readonly dropped?: readonly string[];
}

export interface SlashCommand {
  readonly name: string;
  readonly description?: string;
  readonly hint?: string;
}

export interface Usage {
  /** Tokens of the context in use, and how many it holds. */
  readonly used?: number;
  readonly size?: number;
  readonly cost?: string;
}

/** Where a conversation stands. */
export type Phase =
  /** No agent was chosen, or the chosen one cannot be used: the view offers the choice. */
  | "choose"
  | "starting"
  | "ready"
  | "working"
  /** The agent's program ended or could not be started. */
  | "stopped";

/** Everything about a conversation but its blocks. */
export interface Meta {
  readonly phase: Phase;
  readonly agent?: { readonly id: string; readonly label: string; readonly canTerminal: boolean };
  readonly cwd?: string;
  readonly session?: string;
  readonly title?: string;
  readonly modes: readonly Mode[];
  readonly mode?: string;
  readonly models: readonly Model[];
  readonly model?: string;
  /** How hard the model thinks, where the agent lets it be chosen. */
  readonly efforts: readonly Mode[];
  readonly effort?: string;
  /** The agent's other options, in its order. */
  readonly options: readonly AgentOption[];
  /** The ways to sign in the running agent names, for signing in again when its sign-in ran out. */
  readonly signIn?: readonly SignInMethod[];
  readonly commands: readonly SlashCommand[];
  readonly usage?: Usage;
  /** Whether the agent takes images. */
  readonly images: boolean;
  /** Why it is stopped, or cannot start, in words; and what would mend it. */
  readonly problem?: {
    readonly code: string;
    readonly message: string;
    readonly hint?: string;
    /** The agent wants the user signed in: the ways it can be done from here. */
    readonly auth?: { readonly methods: readonly SignInMethod[] };
  };
  /** When the turn under way began, as a time in milliseconds. */
  readonly since?: number;
}

/** A conversation whole, as a view is given it when it starts. */
export interface ChatSnapshot {
  readonly chat: string;
  readonly meta: Meta;
  readonly blocks: readonly Block[];
  /** The agents and profiles a conversation can be started with. */
  readonly choices: Choices;
  /** The view's settings from the settings window. */
  readonly prefs: Prefs;
}

export interface Choices {
  readonly agents: readonly { readonly id: string; readonly label: string; readonly found: Found }[];
  readonly profiles: readonly Profile[];
}

export interface Prefs {
  readonly diffLayout: "unified" | "split";
  readonly showThinking: boolean;
}

/** A change to a conversation. A view applies them in the order they come. */
export type Op =
  /** A block that is new, or one that takes the place of the block with its id. */
  | { readonly o: "block"; readonly block: Block }
  /** More text for a text or thinking block that is being written. */
  | { readonly o: "append"; readonly id: string; readonly text: string }
  | { readonly o: "meta"; readonly meta: Meta }
  /** Everything shown goes: the conversation is given again from its start. */
  | { readonly o: "reset" };

export interface ChatEvent {
  readonly chat: string;
  readonly ops: readonly Op[];
}

/** What a chat view keeps for its next start. */
export interface ChatState {
  readonly chat?: string;
  readonly agent?: string;
  readonly profile?: string;
  readonly cwd?: string;
  /** The agent's own name for the conversation, to go on with. */
  readonly session?: string;
  readonly draft?: string;
  /** The conversation came from the agent's terminal, whose conversation is wanted. */
  readonly fromTerminal?: boolean;
}

export interface SendArgs {
  readonly text: string;
  readonly atts?: readonly Attachment[];
}

export interface FileHit {
  readonly path: string;
  readonly dir: boolean;
}
