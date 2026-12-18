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
  /** One page of the sessions the chat's agent knows of, with where each is open now. */
  sessions: "chat.sessions",
  /** Opens one of those sessions in the chat: in its place, shared with the chat that has it, or followed. */
  openPast: "chat.open-past",
  /** Brings forward the pane that has a session: the terminal a chat follows, or another. */
  goTo: "chat.go-to",
  /** Ends the terminal a chat follows, and goes on with its session in the chat. */
  takeOver: "chat.take-over",
  /** Goes on with a followed session in the chat, once nothing else has it. */
  continueHere: "chat.continue",
  /** The warning about a mode that asks nothing was put away: it is not shown again. */
  autoWarned: "chat.auto-warned",
  files: "files.search",
  copy: "copy",
  openPath: "open",
  openSettings: "settings.open",
  settingsGet: "settings.get",
  settingsSet: "settings.set",
  /** Asks to be allowed to run the program of an agent the user added. */
  allow: "settings.allow",
  /** Asks to be allowed to run the agents' programs in a distribution of WSL. */
  allowOn: "settings.allow-on",
} as const;

/** The events the plugin's code sends its views. */
export const EVENTS = {
  /** Changes to one conversation, in order. */
  chat: "chat",
  /** The settings changed, or which agents were found. */
  settings: "settings",
  /** The button in the pane's header was pressed: the chat shows its agent's sessions. */
  sessions: "sessions",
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
  /** The agent waits for the user's answer, so nothing is sent to it for them. */
  blocked: "agents.blocked",
  noSession: "agents.no-session",
  /** No coding agent runs in that pane. */
  notRunning: "agents.not-running",
  noFolder: "agents.no-folder",
  /** The agent wants the user to sign in to it first. */
  signIn: "agents.sign-in",
  /** No profile was chosen for that kind of work, so it is not done. */
  jobOff: "agents.job-off",
  /** The profile that was named is not there, or its agent cannot be used. */
  noProfile: "agents.no-profile",
  unknown: "agents.unknown",
  /**
   * What was asked for is on a machine agents cannot run on: over SSH or on a Rex
   * server, where agents run on this machine and in WSL only; `data` is `{ machine, label }`.
   */
  elsewhere: "agents.elsewhere",
  /**
   * The session is open in another pane, whose agent's program has it: `data` is
   * `{ pane, kind }`, `kind` being `terminal` or `chat`.
   */
  inUse: "agents.in-use",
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

/** How long the model thinks before it acts. Each agent has its own words for these. */
export type Effort = "low" | "medium" | "high" | "max";
export const EFFORTS: readonly Effort[] = ["low", "medium", "high", "max"];
export const EFFORT_LABELS: Readonly<Record<Effort, string>> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  max: "Max",
};

/** What the agent may do unasked: nothing, edit files, or only read. */
export type AgentMode = "ask" | "auto" | "read";
export const AGENT_MODES: readonly AgentMode[] = ["ask", "auto", "read"];
export const MODE_LABELS: Readonly<Record<AgentMode, string>> = {
  ask: "Ask before edits",
  auto: "Auto-accept edits",
  read: "Read-only",
};

/** The kinds of work a profile can be chosen for. */
export type Job = "sessions" | "review" | "commit" | "pr";
export const JOBS: readonly Job[] = ["sessions", "review", "commit", "pr"];
export const JOB_LABELS: Readonly<Record<Job, string>> = {
  sessions: "New sessions",
  review: "Git review",
  commit: "Commit messages",
  pr: "PR descriptions",
};

/** The profile each kind of work uses, by the profile's id. A kind left out has none. */
export type Uses = Partial<Record<Job, string>>;

/** The most a profile's instructions may hold. */
export const NOTES_MAX = 4_000;

/** Settings the user uses together, under a name. */
export interface Profile {
  readonly id: string;
  readonly name: string;
  readonly agent: string;
  /** Where the model is run, by one of the names the agent's providers go by. */
  readonly provider?: string;
  readonly model?: string;
  readonly effort?: Effort;
  readonly mode?: AgentMode;
  readonly view?: ViewKind;
  /** Instructions, given to the agent with the first message of a session. */
  readonly notes?: string;
  /** It is written in the configuration file, and is changed there. */
  readonly fromFile?: boolean;
}

export interface Defaults {
  /** The agent a new conversation is with, where no profile is chosen for new sessions. */
  readonly agent?: string;
  readonly view?: ViewKind;
}

/** What one workspace sets over the user's own. */
export interface WorkspaceConfig {
  readonly defaults?: Defaults;
  /** Agents turned off or on for this workspace alone. */
  readonly enabled?: Readonly<Record<string, boolean>>;
  /** The profiles this workspace uses for some kinds of work. */
  readonly uses?: Uses;
}

/** Everything the plugin keeps of the user's choices. */
export interface Config {
  readonly agents: Readonly<Record<string, AgentOverride>>;
  readonly custom: readonly AgentDef[];
  readonly profiles: readonly Profile[];
  readonly defaults: Defaults;
  /** The profile each kind of work uses. */
  readonly uses: Uses;
  /** By the workspace's root folder, or its name where it has none. */
  readonly workspaces: Readonly<Record<string, WorkspaceConfig>>;
}

export const EMPTY_CONFIG: Config = {
  agents: {},
  custom: [],
  profiles: [],
  defaults: {},
  uses: {},
  workspaces: {},
};

/** Whether an agent's programs are on this machine. */
export interface Found {
  readonly tui: boolean;
  readonly acp: boolean;
  /** The plugin has not been allowed to run the program, so it cannot tell. */
  readonly unknown?: boolean;
  /** What the agent's program says its version is, where it says. */
  readonly version?: string;
}

/**
 * Whether an agent can be used: as a terminal and a chat, as a terminal only, not at
 * all, or not known because the plugin may not run its program.
 */
export type AgentState = "ready" | "limited" | "missing" | "unknown";

/** An agent as the views list it. */
export interface AgentRow {
  readonly agent: AgentDef;
  /** As built in, where the user changed it. */
  readonly original?: AgentDef;
  readonly enabled: boolean;
  /** Whether this workspace turned it on or off itself. */
  readonly enabledHere?: boolean;
  readonly found: Found;
  readonly state: AgentState;
  /** What the chat still needs, where the agent runs in a terminal only. */
  readonly needs?: { readonly bin: string; readonly install?: string };
  /** How the agent itself is installed, as a line to show. */
  readonly installTui?: string;
  /** Where its models can be run, by the providers' names. */
  readonly providers: readonly string[];
  /** The distributions of WSL its program was found in, by their names. */
  readonly places?: readonly string[];
}

/** A distribution of WSL, where agents can run too. */
export interface Distro {
  readonly machine: string;
  readonly label: string;
  /** Whether the user let the plugin run the agents' programs there, so that it looked. */
  readonly allowed: boolean;
}

/** What a profile can be set to for one agent and provider. */
export interface ProfileLists {
  readonly models: readonly Model[];
  /** The efforts and modes the agent has a word for. */
  readonly efforts: readonly Effort[];
  readonly modes: readonly AgentMode[];
  /** When the agent last said what it offers, as a time; left out where it never did. */
  readonly at?: number;
}

/** A place models are run, as the views name it. */
export interface ProviderInfo {
  readonly name: string;
  /** The plugin's picture for it. */
  readonly icon: string;
}

/** What the settings view shows. */
export interface SettingsSnapshot {
  readonly config: Config;
  readonly agents: readonly AgentRow[];
  readonly workspace: { readonly key: string; readonly name: string; readonly root?: string };
  /** What a new conversation would use here, with everything applied. */
  readonly resolved: { readonly agent?: string; readonly profile?: string; readonly view: ViewKind };
  /** How an agent is opened where nothing says: the plugin's setting in the settings window. */
  readonly fallbackView: ViewKind;
  readonly providers: Readonly<Record<string, ProviderInfo>>;
  /** What profiles can be set to, by `<agent>|<provider>`; the provider is empty for none. */
  readonly lists: Readonly<Record<string, ProfileLists>>;
  /** The kinds of work whose profile the configuration file names: changed there. */
  readonly fileJobs: readonly Job[];
  /** What is wrong with the profiles and jobs written in the configuration file. */
  readonly problems: readonly string[];
  /** The distributions of WSL there are. */
  readonly distros?: readonly Distro[];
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
      /** The tool's own name where the agent says it ("Bash", "Grep"). */
      readonly name?: string;
      /** The command a shell tool ran, and what the agent said it is for. */
      readonly command?: string;
      readonly about?: string;
      /** A subagent the agent started: a session of its own, with when it began. */
      readonly sub?: { readonly at: number };
      /** The subagent call (its block's id) this tool ran under, where the agent says. */
      readonly parent?: string;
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
  | { readonly id: string; readonly t: "note"; readonly text: string; readonly tone?: "info" | "warn" | "error" }
  | {
      /**
       * The agent made its context smaller: it goes on from a summary of what came before,
       * which it wrote itself (a conversation given again shows it in place of that part).
       */
      readonly id: string;
      readonly t: "compact";
      readonly status: CompactStatus;
      /** The summary, in Markdown, once the agent gives it. */
      readonly md: string;
      readonly error?: string;
    };

/** Where a compaction of an agent's context is: under way, done, failed or called off. */
export type CompactStatus = "running" | "done" | "failed" | "stopped";

/**
 * What a mode of an agent lets it do unasked, as far as that can be told: nothing,
 * edit files, only plan, or everything. It says how the mode is drawn, nothing more.
 */
export type ModeKind = "ask" | "edits" | "plan" | "auto" | "other";

export interface Mode {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  /** Set on an agent's modes, where the conversation shows them. */
  readonly kind?: ModeKind;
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

/**
 * Tokens of some work, split the way the agent counts them. Each is there only where the
 * agent says it: some say none of this, and the split differs between models' makers.
 */
export interface Tokens {
  /** Read afresh, not from a cache. */
  readonly input?: number;
  /** Read from the model's cache of what came before. */
  readonly cacheRead?: number;
  /** Written to that cache, for the turns that follow. */
  readonly cacheWrite?: number;
  readonly output?: number;
  /** Of the output, what went to the model's thinking. */
  readonly thought?: number;
  readonly total?: number;
}

/** What one model took, where an agent ran more than one in a conversation. */
export interface ModelTokens {
  readonly model: string;
  readonly total: number;
}

export interface Usage {
  /** Tokens of the context in use, and how many it holds. */
  readonly used?: number;
  readonly size?: number;
  readonly cost?: string;
  /** What the last finished turn took. */
  readonly turn?: Tokens;
  /** What the turns since the conversation was opened here took, together. */
  readonly spent?: Tokens;
  /** Those turns' tokens by model, largest first. */
  readonly models?: readonly ModelTokens[];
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
  /** The models that were last picked for this agent, newest first, by id. */
  readonly recent?: readonly string[];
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
  /** Whether the running agent can list its sessions, for the button that shows them. */
  readonly canList?: boolean;
  /**
   * The chat shows a session that a terminal has, as it goes on there, and takes no
   * message of its own until it is let have it.
   */
  readonly follow?: Follow;
}

/** How a session that a chat follows stands in the terminal that has it. */
export interface Follow {
  /** The terminal's pane, while one has the session. */
  readonly pane?: string;
  /** What the terminal is called, to say where the session is. */
  readonly title?: string;
  /** The agent there is at work, as far as can be told. */
  readonly busy: boolean;
  /** The agent there waits on the user, as its terminal said. */
  readonly waiting?: boolean;
  /** No terminal has the session any more: the chat can go on with it. */
  readonly ended: boolean;
  /** Why the session cannot be shown as it goes on, where it cannot. */
  readonly problem?: string;
}

/** Which folders the sessions are listed from. */
export type SessionScope = "folder" | "all";

/** Where a session is open now, other than in the chat that asks. */
export interface SessionHolder {
  readonly kind: "chat" | "terminal";
  /** The pane it is in, where that is known. */
  readonly pane?: string;
  /** What that pane is called. */
  readonly title?: string;
  /** The chat's id, for one that a chat has. */
  readonly chat?: string;
}

/** A session an agent keeps, as the list of them shows it. */
export interface SessionRow {
  readonly id: string;
  readonly cwd: string;
  readonly title?: string;
  /** When something last happened in it, as an ISO 8601 time. */
  readonly updatedAt?: string;
  /** It is the session the chat shows. */
  readonly current?: boolean;
  readonly holder?: SessionHolder;
}

export interface SessionPage {
  readonly rows: readonly SessionRow[];
  /** The cursor of the next page, where there is one. */
  readonly next?: string;
  /** The folder the sessions are of, where they are of one. */
  readonly folder?: string;
}

/** How a session from the list is opened: in the chat's place, with the chat that has it, or followed. */
export type OpenHow = "load" | "share" | "follow";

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
  /** The warning about a mode that asks nothing was put away once, for good. */
  readonly autoWarned: boolean;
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
  /**
   * When the agent's program started in that terminal, in milliseconds since the epoch,
   * where that is known and the terminal's session is not: only a conversation of the
   * agent's that went on since then can be the terminal's.
   */
  readonly terminalStarted?: number;
  /** The name of a first message the plugin's code holds for it, said once it is ready. */
  readonly kick?: string;
  /**
   * The distribution of WSL its agent runs in, by the machine's id, where it is not this
   * machine: its folder is then a path there.
   */
  readonly machine?: string;
}

export interface SendArgs {
  readonly text: string;
  readonly atts?: readonly Attachment[];
}

export interface FileHit {
  readonly path: string;
  readonly dir: boolean;
}
