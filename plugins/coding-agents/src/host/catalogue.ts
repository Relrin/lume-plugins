/**
 * What is known of each coding agent that is built in: its programs, the program that
 * speaks the protocol for it, how each is installed, its picture, where its models can
 * be run, and its own words for the things a profile sets.
 *
 * An agent has its own names for a model, for how hard it thinks and for what it may do
 * unasked, in its terminal program's arguments and in what it offers a chat. A profile
 * says those things once, and this says them again in each agent's words. Where an
 * agent's word for something is not known, nothing is listed: that part of a profile is
 * then left out when the agent is started, and the user is told so.
 *
 * Nothing here calls anything.
 */

import type { AgentDef, AgentMode, Effort, Model, ModeKind, ProviderInfo } from "../shared.ts";

/** What choosing a provider adds when an agent is started. Empty where it needs nothing. */
export interface Applied {
  /** Variables for the agent's programs. Never a key or a token: only what selects. */
  readonly env?: Readonly<Record<string, string>>;
  /** Arguments for the program that speaks the protocol. */
  readonly acpArgs?: readonly string[];
  /** Arguments for the terminal program. */
  readonly tuiArgs?: readonly string[];
}

/**
 * Arguments of the terminal program, with `{value}` where the agent's own word goes.
 * A mode or an effort that is listed with no arguments is how the agent starts anyway:
 * it is applied by adding nothing. One that is not listed is not applied.
 */
export interface Flags {
  readonly model?: readonly string[];
  /** By what the profile says, the whole arguments: an agent's modes are seldom one flag. */
  readonly mode?: Partial<Record<AgentMode, readonly string[]>>;
  readonly effort?: Partial<Record<Effort, readonly string[]>>;
}

export interface CatalogueAgent extends AgentDef {
  /** The package that speaks the protocol for it, where that is not the agent itself. */
  readonly adapter?: { readonly package: string; readonly bin: string };
  /** How the agent itself is installed, as a line to show. */
  readonly installTui?: string;
  /** One of the application's own tiles, by name. */
  readonly tile?: string;
  /** One of the plugin's pictures, where the application has no tile for the agent. */
  readonly image?: string;
  /** Where its models can be run, the first being the one it uses unasked. */
  readonly providers: readonly string[];
  /** What choosing each provider adds. A provider not listed here is not applied. */
  readonly apply: Readonly<Record<string, Applied>>;
  /** Its models are named `<provider>/<model>`, so the provider is chosen with the model. */
  readonly providerInModel?: boolean;
  /** The ids a chat's agent may give each mode: the first one it offers is used. */
  readonly modes: Readonly<Record<AgentMode, readonly string[]>>;
  /** The values a chat's agent may give each effort: the first one it offers is used. */
  readonly efforts: Readonly<Record<Effort, readonly string[]>>;
  readonly flags: Flags;
  /** The models to choose from until the agent has said which it offers, by provider. */
  readonly models: Readonly<Record<string, readonly Model[]>>;
  /**
   * The terminal program's arguments that begin a new session under an id it is given,
   * with `{session}` where the id goes: the plugin then knows which session the terminal
   * is on without asking. Only where the agent's protocol program lists the session by
   * that same id, and where the program goes on with the session when it is started
   * again with them: a terminal is started again as it was when the app is. Claude Code
   * refuses an id it has a session of, and is known by the file it keeps of each of its
   * programs instead.
   */
  readonly newId?: readonly string[];
}

/** Where models are run, by the names profiles use. */
export const PROVIDERS: Readonly<Record<string, ProviderInfo>> = {
  anthropic: { name: "Anthropic", icon: "provider-anthropic" },
  bedrock: { name: "Amazon Bedrock", icon: "provider-bedrock" },
  vertex: { name: "Vertex AI", icon: "provider-vertex" },
  openai: { name: "OpenAI", icon: "provider-openai" },
  azure: { name: "Azure OpenAI", icon: "provider-azure" },
  google: { name: "Google AI", icon: "provider-google" },
  github: { name: "GitHub", icon: "provider-github" },
  openrouter: { name: "OpenRouter", icon: "provider-openrouter" },
  ollama: { name: "Ollama (local)", icon: "provider-ollama" },
  cursor: { name: "Cursor", icon: "cursor" },
  qwen: { name: "Qwen", icon: "qwen" },
};

const NO_MODES: Readonly<Record<AgentMode, readonly string[]>> = { ask: [], auto: [], read: [] };
const NO_EFFORTS: Readonly<Record<Effort, readonly string[]>> = { low: [], medium: [], high: [], max: [] };
/** An agent whose efforts are called what a profile calls them. */
const PLAIN_EFFORTS: Readonly<Record<Effort, readonly string[]>> = {
  low: ["low"],
  medium: ["medium"],
  high: ["high"],
  max: ["max", "xhigh"],
};

export const CATALOGUE: readonly CatalogueAgent[] = [
  {
    id: "claude",
    label: "Claude Code",
    tui: { program: "claude", args: [] },
    acp: { program: "claude-agent-acp", args: [] },
    acpFallbacks: ["claude-code-acp"],
    resume: ["--resume", "{session}"],
    adapter: { package: "@agentclientprotocol/claude-agent-acp", bin: "claude-agent-acp" },
    install: "npm install -g @agentclientprotocol/claude-agent-acp",
    installTui: "npm install -g @anthropic-ai/claude-code",
    tile: "claude",
    providers: ["anthropic", "bedrock", "vertex"],
    apply: {
      anthropic: {},
      bedrock: { env: { CLAUDE_CODE_USE_BEDROCK: "1" } },
      vertex: { env: { CLAUDE_CODE_USE_VERTEX: "1" } },
    },
    modes: { ask: ["default"], auto: ["acceptEdits"], read: ["plan"] },
    efforts: PLAIN_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: {
        ask: ["--permission-mode", "manual"],
        auto: ["--permission-mode", "acceptEdits"],
        read: ["--permission-mode", "plan"],
      },
      effort: {
        low: ["--effort", "low"],
        medium: ["--effort", "medium"],
        high: ["--effort", "high"],
        max: ["--effort", "max"],
      },
    },
    models: {
      anthropic: [
        { id: "opus", name: "Opus" },
        { id: "sonnet", name: "Sonnet" },
        { id: "haiku", name: "Haiku" },
      ],
    },
  },
  {
    id: "codex",
    label: "Codex",
    tui: { program: "codex", args: [] },
    acp: { program: "codex-acp", args: [] },
    resume: ["resume", "{session}"],
    adapter: { package: "@agentclientprotocol/codex-acp", bin: "codex-acp" },
    install: "npm install -g @agentclientprotocol/codex-acp",
    installTui: "npm install -g @openai/codex",
    image: "codex",
    providers: ["openai", "azure"],
    // Azure is set up in Codex's own configuration, under a name of the user's.
    apply: { openai: {} },
    modes: { ask: [], auto: [], read: ["read-only"] },
    efforts: PLAIN_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: { ask: [], read: ["--sandbox", "read-only"] },
      effort: {
        low: ["-c", "model_reasoning_effort=low"],
        medium: ["-c", "model_reasoning_effort=medium"],
        high: ["-c", "model_reasoning_effort=high"],
        max: ["-c", "model_reasoning_effort=max"],
      },
    },
    models: {},
  },
  {
    id: "pi",
    label: "Pi",
    tui: { program: "pi", args: [] },
    acp: { program: "pi-acp", args: [] },
    resume: ["--session", "{session}"],
    newId: ["--session-id", "{session}"],
    adapter: { package: "pi-acp", bin: "pi-acp" },
    install: "npm install -g pi-acp",
    installTui: "npm install -g @earendil-works/pi-coding-agent",
    image: "pi",
    providers: ["anthropic", "openai", "openrouter", "ollama"],
    // Pi names a model `<provider>/<model>`: the provider comes with the model.
    apply: { anthropic: {}, openai: {}, openrouter: {}, ollama: {} },
    providerInModel: true,
    // Pi asks about nothing and has no way to be told to: its modes are not applied.
    modes: NO_MODES,
    efforts: { low: ["low"], medium: ["medium"], high: ["high"], max: ["max", "xhigh", "high"] },
    flags: {
      model: ["--model", "{value}"],
      effort: {
        low: ["--thinking", "low"],
        medium: ["--thinking", "medium"],
        high: ["--thinking", "high"],
        max: ["--thinking", "max"],
      },
    },
    models: {},
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    tui: { program: "gemini", args: [] },
    acp: { program: "gemini", args: ["--acp"] },
    resume: ["--resume", "{session}"],
    installTui: "npm install -g @google/gemini-cli",
    tile: "gemini",
    providers: ["google", "vertex"],
    apply: { google: {}, vertex: { env: { GOOGLE_GENAI_USE_VERTEXAI: "true" } } },
    modes: { ask: ["default"], auto: ["autoEdit"], read: ["plan"] },
    efforts: NO_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: {
        ask: ["--approval-mode", "default"],
        auto: ["--approval-mode", "auto_edit"],
        read: ["--approval-mode", "plan"],
      },
    },
    models: {},
  },
  {
    id: "opencode",
    label: "OpenCode",
    tui: { program: "opencode", args: [] },
    acp: { program: "opencode", args: ["acp"] },
    resume: ["--session", "{session}"],
    installTui: "npm install -g opencode-ai",
    tile: "opencode",
    providers: ["anthropic", "openai", "openrouter"],
    // OpenCode names a model `<provider>/<model>`: the provider comes with the model.
    apply: { anthropic: {}, openai: {}, openrouter: {} },
    providerInModel: true,
    modes: NO_MODES,
    efforts: PLAIN_EFFORTS,
    flags: {},
    models: {},
  },
  {
    id: "antigravity",
    label: "Antigravity",
    tui: { program: "agy", args: [] },
    acp: { program: "agy", args: ["acp"] },
    resume: [],
    installTui: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
    image: "antigravity",
    providers: ["google"],
    apply: { google: {} },
    modes: NO_MODES,
    efforts: NO_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: { ask: [], auto: ["--mode=accept-edits"], read: ["--mode=plan"] },
    },
    models: {},
  },
  {
    id: "copilot",
    label: "GitHub Copilot",
    tui: { program: "copilot", args: [] },
    acp: { program: "copilot", args: ["--acp"] },
    resume: ["--resume", "{session}"],
    installTui: "npm install -g @github/copilot",
    tile: "copilot",
    providers: ["github"],
    apply: { github: {} },
    modes: NO_MODES,
    efforts: NO_EFFORTS,
    // Copilot has no way to accept edits alone: only every tool at once, which is more.
    flags: {
      model: ["--model={value}"],
      mode: { ask: ["--mode=interactive"], read: ["--mode=plan"] },
      effort: {
        low: ["--effort=low"],
        medium: ["--effort=medium"],
        high: ["--effort=high"],
        max: ["--effort=max"],
      },
    },
    models: {},
  },
  {
    id: "cursor",
    label: "Cursor",
    tui: { program: "cursor-agent", args: [] },
    acp: { program: "cursor-agent", args: ["acp"] },
    resume: ["--resume", "{session}"],
    installTui: "curl https://cursor.com/install -fsS | bash",
    tile: "cursor",
    providers: ["cursor"],
    apply: { cursor: {} },
    modes: { ask: ["agent"], auto: [], read: ["plan"] },
    efforts: NO_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: { ask: [], read: ["--mode", "plan"] },
    },
    models: {},
  },
  {
    id: "goose",
    label: "Goose",
    tui: { program: "goose", args: ["session"] },
    acp: { program: "goose", args: ["acp"] },
    resume: [],
    installTui: "brew install block-goose-cli",
    image: "goose",
    providers: ["anthropic", "openai", "ollama"],
    apply: {},
    modes: NO_MODES,
    efforts: NO_EFFORTS,
    flags: {},
    models: {},
  },
  {
    id: "qwen",
    label: "Qwen Code",
    tui: { program: "qwen", args: [] },
    acp: { program: "qwen", args: ["--acp"] },
    resume: [],
    installTui: "npm install -g @qwen-code/qwen-code",
    tile: "qwen",
    providers: ["qwen"],
    apply: { qwen: {} },
    modes: NO_MODES,
    efforts: PLAIN_EFFORTS,
    flags: {
      model: ["--model", "{value}"],
      mode: {
        ask: ["--approval-mode", "default"],
        auto: ["--approval-mode", "auto-edit"],
        read: ["--approval-mode", "plan"],
      },
    },
    models: {},
  },
];

/** The agents built in, as the rest of the plugin has them: what the user may change. */
export const BUILT_IN: readonly AgentDef[] = CATALOGUE.map((agent) => ({
  id: agent.id,
  label: agent.label,
  tui: agent.tui,
  acp: agent.acp,
  ...(agent.acpFallbacks ? { acpFallbacks: agent.acpFallbacks } : {}),
  resume: agent.resume,
  ...(agent.install ? { install: agent.install } : {}),
}));

/** What is known of an agent beyond its programs; nothing of one the user added. */
export function catalogueOf(id: string | undefined): CatalogueAgent | undefined {
  return id === undefined ? undefined : CATALOGUE.find((agent) => agent.id === id);
}

/** The picture a pane that runs an agent is known by: a tile, or one of the plugin's. */
export function pictureOf(id: string | undefined): string {
  const known = catalogueOf(id);
  return known?.tile ?? known?.image ?? "agents";
}

/**
 * The agent's ids for a mode a profile names, in the order they are tried. An agent the
 * user added has none: what it calls its modes is not known.
 */
export function modeIds(id: string, mode: AgentMode): readonly string[] {
  return catalogueOf(id)?.modes[mode] ?? [];
}

/** The agent's values for an effort; an agent the user added is tried with the plain word. */
export function effortIds(id: string, effort: Effort): readonly string[] {
  const known = catalogueOf(id);
  return known ? known.efforts[effort] : PLAIN_EFFORTS[effort];
}

/**
 * What a mode of an agent lets it do unasked, for drawing it: by what is known of the
 * agent, or else by what the mode is called. A mode that lets everything through is
 * told from one that only lets edits through, since it is the one to be warned of.
 */
export function modeKind(id: string | undefined, mode: string, name = ""): ModeKind {
  const words = `${mode} ${name}`.toLowerCase();
  if (/bypass|yolo|danger|full[\s_-]?auto|don.?t[\s_-]?ask|skip[\s_-]?perm|\bauto\b(?!.*edit)/.test(words)) return "auto";
  const known = catalogueOf(id);
  if (known?.modes.read.includes(mode)) return "plan";
  if (known?.modes.auto.includes(mode)) return "edits";
  if (known?.modes.ask.includes(mode)) return "ask";
  if (/plan|read|architect/.test(words)) return "plan";
  if (/accept|edit|write/.test(words)) return "edits";
  if (/default|ask|manual|normal|agent|code|build/.test(words)) return "ask";
  return "other";
}

/**
 * The mode a profile meant by a word of the agent's own, as profiles were once kept:
 * `plan` for Claude Code is read-only. Nothing where the word is not known.
 */
export function modeFromWord(id: string, word: string): AgentMode | undefined {
  if (word === "ask" || word === "auto" || word === "read") return word;
  const known = catalogueOf(id);
  if (!known) return undefined;
  for (const mode of ["ask", "auto", "read"] as const) {
    if (known.modes[mode].includes(word)) return mode;
  }
  return undefined;
}
