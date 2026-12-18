/** What the plugin's code and its views say to each other, written once for both. */

/** The calls a view makes of the plugin's code, by name. */
export const CALLS = {
  /** Everything the panel draws. */
  state: "state",
  /** Keeps a pipeline: a new one, or one changed. */
  save: "save",
  remove: "remove",
  /** Starts a run of a pipeline. */
  run: "run",
  /** Starts a run that hands one agent's work to another. */
  handOff: "hand-off",
  /** Passes a handoff that waited for the user on to its step. */
  deliver: "deliver",
  skip: "skip",
  /** Tries a step again that failed or needs the user. */
  retry: "retry",
  /** Takes a step as done, with the note the user gives for it. */
  finish: "finish",
  stop: "stop",
  /** Forgets a run that has ended. */
  forget: "forget",
  /** Brings a step's pane to the front. */
  show: "show",
} as const;

/** The events the plugin's code sends its views. */
export const EVENTS = { changed: "changed" } as const;

/** The plugin's views, by the names the manifest gives them. */
export const VIEWS = ["side"] as const;

/** The plugin that knows the agents. */
export const AGENTS = "addons.coding-agents";

/** Whether a handoff waits for the user before it is passed on. */
export type Gate = "review" | "auto";

/** Where a step's agent is: one that is open, or one opened when the step begins. */
export type Target =
  | { readonly kind: "pane"; readonly pane: string }
  | {
      readonly kind: "start";
      readonly agent?: string;
      readonly profile?: string;
      readonly machine?: string;
      readonly machineLabel?: string;
      readonly cwd?: string;
      readonly label: string;
    };

/** What a handoff into a step carries besides the notes of the steps before it. */
export interface Include {
  /** The end of what the agents before it said or showed. */
  readonly session?: boolean;
  /** What the developer wrote for it. */
  readonly comments?: boolean;
}

export interface Step {
  readonly id: string;
  readonly name: string;
  readonly target: Target;
  /** What the agent is asked to do. Left out, it is only handed what came before. */
  readonly task?: string;
  /** The steps that must be done first. None: it begins with the run. */
  readonly after: readonly string[];
  readonly gate: Gate;
  readonly include: Include;
  /** The developer's standing words for every handoff into this step. */
  readonly comment?: string;
  /**
   * Its agent is at work already on something the developer asked it: nothing is said to
   * it as the step begins, and it is asked for its note once it is ready.
   */
  readonly adopt?: boolean;
}

export interface Pipeline {
  readonly id: string;
  readonly name: string;
  readonly steps: readonly Step[];
}

/** How a step of a run stands. */
export type StepState = "waiting" | "review" | "starting" | "running" | "done" | "failed" | "skipped";

/** What a step wants of the developer, where it wants something. */
export type Needs = "answer" | "note";

export interface RunStep {
  readonly id: string;
  readonly state: StepState;
  /** The pane its agent is in, once that is known. */
  readonly pane?: string;
  readonly needs?: Needs;
  readonly message?: string;
  /** When it began, in milliseconds since 1970. */
  readonly since?: number;
  /** Its agent was seen at work since it began or was last asked for its note. */
  readonly worked?: boolean;
  /** How many times it was asked for its note. */
  readonly nudges?: number;
  /** A message to it is on its way. */
  readonly sending?: boolean;
  /** The note its agent wrote. */
  readonly note?: string;
  /** The end of what its agent said or showed, kept where a later step wants it. */
  readonly excerpt?: string;
  /** The notes handed to it as the developer changed them, by the step each is from. */
  readonly edited?: Readonly<Record<string, string>>;
  /** What the developer wrote for this one handoff. */
  readonly said?: string;
}

export type RunState = "running" | "done" | "failed" | "stopped";

export interface Run {
  readonly id: string;
  /** The pipeline as it was when the run began. */
  readonly pipeline: Pipeline;
  readonly state: RunState;
  readonly steps: readonly RunStep[];
  readonly began: number;
  readonly ended?: number;
  /** The developer's word that the run's agents may be sent to without asking. */
  readonly permit?: string;
}

/** An agent session a step can name, as the panel lists it. */
export interface AgentChoice {
  readonly pane: string;
  readonly label: string;
  readonly title: string;
  readonly state: string;
  /** Where it is, as "This PC" or the machine's name. */
  readonly host: string;
  readonly machine?: string;
}

/** A new session a step can open. */
export interface StartChoice {
  readonly agent: string;
  readonly profile?: string;
  readonly label: string;
}

export interface MachineChoice {
  readonly id: string;
  readonly label: string;
}

/** Everything the panel draws. */
export interface Shown {
  readonly pipelines: readonly Pipeline[];
  readonly runs: readonly Run[];
  readonly agents: readonly AgentChoice[];
  readonly starts: readonly StartChoice[];
  readonly machines: readonly MachineChoice[];
  /** Whether Coding agents is there to ask. */
  readonly ready: boolean;
  /** The developer asked, from a pane's menu, to hand its agent's work on: the pane, and which asking it was. */
  readonly ask?: { readonly from: string; readonly nonce: number };
}

/** What a view gives to hand one agent's work to another. */
export interface HandOff {
  readonly from: string;
  readonly to: Target;
  readonly gate: Gate;
  /** What the second agent is asked to do with it. */
  readonly task?: string;
  /** The developer's words for it. */
  readonly comment?: string;
  /** Whether the end of the first agent's session goes with its note. */
  readonly session?: boolean;
}

/** The most a note holds, and the most of a session that is passed on, in characters. */
export const NOTE_MAX = 16 * 1024;
export const EXCERPT_MAX = 6 * 1024;
/** How often an agent that ended its turn without a note is asked for it. */
export const NUDGES_MAX = 2;
