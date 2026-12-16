/**
 * The Agent Client Protocol, from the client's side: the messages this plugin sends an
 * agent and the ones it takes from it, over an `RpcPeer`. Only what the plugin uses is
 * written down here; an agent may send more, which is passed over.
 *
 * The plugin offers the agent neither its files nor a terminal: an agent reads, writes
 * and runs by itself, in the folder its session was given.
 *
 * The shapes of what is asked are written out as types, so that they can be held
 * against the protocol's own.
 */

import { RpcFailure, RpcPeer, unsupported } from "./rpc.ts";
import { type Took, tookOf } from "./tokens.ts";

/** The protocol's version this client speaks. */
export const PROTOCOL = 1;

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string; uri?: string | null }
  | { type: "audio"; data: string; mimeType: string }
  | { type: "resource_link"; uri: string; name: string; mimeType?: string | null; title?: string | null }
  | {
      type: "resource";
      resource: { uri: string; text: string; mimeType?: string | null } | { uri: string; blob: string; mimeType?: string | null };
    };

export type ToolCallContent =
  | { type: "content"; content: ContentBlock }
  | { type: "diff"; path: string; oldText?: string | null; newText: string }
  | { type: "terminal"; terminalId: string }
  /** Another session the tool started; not shown. */
  | { type: "session" };

export interface ToolCallFields {
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: "pending" | "in_progress" | "completed" | "failed" | null;
  content?: ToolCallContent[] | null;
  locations?: { path: string; line?: number | null }[] | null;
  rawInput?: unknown;
  rawOutput?: unknown;
  /** What the agent adds of its own: Claude Code names the subagent call a tool ran under. */
  _meta?: Record<string, unknown> | null;
}

export interface ConfigValue {
  value: string;
  name: string;
  description?: string | null;
}

export interface ConfigOption {
  id: string;
  name: string;
  description?: string | null;
  category?: string | null;
  type: string;
  currentValue: string | boolean;
  options?: (ConfigValue | { group: string; name: string; options: ConfigValue[] })[];
}

export interface ModeState {
  currentModeId: string;
  availableModes: { id: string; name: string; description?: string | null }[];
}

export interface ModelState {
  currentModelId: string;
  availableModels: { modelId: string; name: string; description?: string | null }[];
}

export type SessionUpdate =
  | { sessionUpdate: "user_message_chunk"; content: ContentBlock }
  | { sessionUpdate: "agent_message_chunk"; content: ContentBlock }
  | { sessionUpdate: "agent_thought_chunk"; content: ContentBlock }
  | ({ sessionUpdate: "tool_call" } & ToolCallFields)
  | ({ sessionUpdate: "tool_call_update" } & ToolCallFields)
  | {
      sessionUpdate: "plan";
      entries: { content: string; priority?: string; status: "pending" | "in_progress" | "completed" }[];
    }
  | {
      sessionUpdate: "available_commands_update";
      availableCommands: { name: string; description?: string; input?: { hint?: string } | null }[];
    }
  | {
      sessionUpdate: "compaction_update";
      compactionId: string;
      status: string;
      summary?: ContentBlock[] | null;
      error?: string | null;
    }
  | { sessionUpdate: "compaction_summary_chunk"; compactionId: string; content: ContentBlock }
  | { sessionUpdate: "current_mode_update"; currentModeId: string }
  | { sessionUpdate: "config_option_update"; configOptions: ConfigOption[] }
  | { sessionUpdate: "session_info_update"; title?: string | null }
  | {
      sessionUpdate: "usage_update";
      used?: number;
      size?: number;
      cost?: { amount?: number; currency?: string } | null;
    }
  | { sessionUpdate: string; [key: string]: unknown };

export interface PermissionRequest {
  sessionId: string;
  toolCall: ToolCallFields;
  options: { optionId: string; name: string; kind: string }[];
}

export type PermissionOutcome = { outcome: "selected"; optionId: string } | { outcome: "cancelled" };

/**
 * A way to sign in that an agent names. One of type `terminal` is not asked of the agent:
 * the user signs in by running the agent's program in a terminal, with these arguments
 * and variables added.
 */
export interface AuthMethod {
  id: string;
  name: string;
  description?: string | null;
  /** `agent` when left out. */
  type?: string | null;
  args?: string[] | null;
  env?: Record<string, string> | null;
  _meta?: Record<string, unknown> | null;
}

export interface Initialized {
  protocolVersion: number;
  agentCapabilities?: {
    loadSession?: boolean;
    promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
    sessionCapabilities?: { list?: unknown; resume?: unknown; close?: unknown; title?: unknown } | null;
  };
  agentInfo?: { name?: string; title?: string | null; version?: string; _meta?: Record<string, unknown> | null } | null;
  authMethods?: AuthMethod[] | null;
}

/** What this client tells an agent it can do. */
export interface ClientCapabilities {
  fs: { readTextFile: boolean; writeTextFile: boolean };
  terminal: boolean;
  /** The user can be sent to a terminal to sign in. */
  auth: { terminal: boolean };
  /**
   * Options that are on or off are shown, beside those with a list of values; a compaction
   * of the context is told as one, with its summary, not as the user's words or a tool.
   */
  session: { configOptions: { boolean: Record<string, never> }; compaction: Record<string, never> };
}

export interface InitializeParams {
  protocolVersion: number;
  clientCapabilities: ClientCapabilities;
  clientInfo: { name: string; title: string; version: string };
}

export interface AuthenticateParams {
  methodId: string;
}

export interface NewSessionParams {
  cwd: string;
  mcpServers: never[];
}

/** What `session/load` and `session/resume` are both asked with. */
export interface OpenSessionParams {
  sessionId: string;
  cwd: string;
  mcpServers: never[];
}

export interface CloseSessionParams {
  sessionId: string;
}

export interface SetTitleParams {
  sessionId: string;
  title: string;
}

export interface ListSessionsParams {
  cwd?: string;
  cursor?: string;
}

export interface PromptParams {
  sessionId: string;
  prompt: ContentBlock[];
}

export interface SetModeParams {
  sessionId: string;
  modeId: string;
}

/** An option with a list of values is set by the value's id; one that is on or off says so. */
export type SetConfigParams =
  | { sessionId: string; configId: string; value: string }
  | { sessionId: string; configId: string; type: "boolean"; value: boolean };

export interface SessionSetup {
  sessionId?: string;
  modes?: ModeState | null;
  models?: ModelState | null;
  configOptions?: ConfigOption[] | null;
}

export interface SessionInfo {
  sessionId: string;
  cwd: string;
  title?: string | null;
  updatedAt?: string | null;
}

/** One page of the sessions an agent knows of, and the cursor of the next where there is one. */
export interface SessionPage {
  sessions: SessionInfo[];
  next?: string;
}

export type StopReason = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled";

/** How a turn ended, and what it took where the agent says. */
export interface Turned extends Took {
  readonly reason: StopReason;
}

/** What the agent says without being asked. */
export interface AcpListener {
  update(session: string, update: SessionUpdate): void;
  /** The agent asks before it uses a tool; the answer is what the user chose. */
  permission(request: PermissionRequest): Promise<PermissionOutcome>;
  /** A line of the agent's that was not the protocol. */
  stray?(line: string): void;
}

/** The agent needs the user to sign in to it before it will open a session. */
export const AUTH_REQUIRED = -32000;
/** The agent knows nothing by that name: a session, mostly. */
export const NOT_FOUND = -32002;

export const CAPABILITIES: ClientCapabilities = {
  fs: { readTextFile: false, writeTextFile: false },
  terminal: false,
  auth: { terminal: true },
  session: { configOptions: { boolean: {} }, compaction: {} },
};

export class AcpClient {
  readonly rpc: RpcPeer;
  private info: Initialized | null = null;

  constructor(write: (line: string) => void, listener: AcpListener) {
    this.rpc = new RpcPeer(write, {
      request: async (method, params) => {
        if (method === "session/request_permission") {
          return { outcome: await listener.permission(params as PermissionRequest) };
        }
        throw unsupported(method);
      },
      notification: (method, params) => {
        if (method !== "session/update") return;
        const told = params as { sessionId?: unknown; update?: unknown } | null;
        if (typeof told?.sessionId !== "string" || typeof told.update !== "object" || told.update === null) return;
        listener.update(told.sessionId, told.update as SessionUpdate);
      },
      ...(listener.stray ? { stray: listener.stray } : {}),
    });
  }

  /** Takes one line the agent wrote. */
  feed(line: string): void {
    this.rpc.feed(line);
  }

  close(reason: string): void {
    this.rpc.close(reason);
  }

  async initialize(client: { name: string; title: string; version: string }): Promise<Initialized> {
    const params: InitializeParams = { protocolVersion: PROTOCOL, clientCapabilities: CAPABILITIES, clientInfo: client };
    const answer = await this.rpc.request<Initialized>("initialize", params);
    if (typeof answer?.protocolVersion !== "number" || answer.protocolVersion !== PROTOCOL) {
      throw new RpcFailure({
        code: -32600,
        message: `the agent speaks version ${String(answer?.protocolVersion)} of the protocol, and this plugin version ${PROTOCOL}`,
      });
    }
    this.info = answer;
    return answer;
  }

  get canLoad(): boolean {
    return this.info?.agentCapabilities?.loadSession === true;
  }

  get canList(): boolean {
    const list = this.info?.agentCapabilities?.sessionCapabilities?.list;
    return list !== undefined && list !== null;
  }

  /** Whether a session can be gone on with without the agent giving it all again. */
  get canResume(): boolean {
    const resume = this.info?.agentCapabilities?.sessionCapabilities?.resume;
    return resume !== undefined && resume !== null;
  }

  get canClose(): boolean {
    const close = this.info?.agentCapabilities?.sessionCapabilities?.close;
    return close !== undefined && close !== null;
  }

  /** Whether the agent keeps a title the user gives a session. */
  get canTitle(): boolean {
    const title = this.info?.agentCapabilities?.sessionCapabilities?.title;
    return title !== undefined && title !== null;
  }

  /** Gives a session the user's title, which the agent keeps in place of its own. */
  async setTitle(session: string, title: string): Promise<void> {
    const params: SetTitleParams = { sessionId: session, title };
    await this.rpc.request("session/set_title", params);
  }

  /** The ways to sign in the agent named. */
  get authMethods(): AuthMethod[] {
    const methods = this.info?.authMethods;
    return Array.isArray(methods)
      ? methods.filter((method) => method && typeof method.id === "string" && typeof method.name === "string")
      : [];
  }

  get takesImages(): boolean {
    return this.info?.agentCapabilities?.promptCapabilities?.image === true;
  }

  get takesResources(): boolean {
    return this.info?.agentCapabilities?.promptCapabilities?.embeddedContext === true;
  }

  /** Signs in by a way the agent does itself. Never asked for a way of type `terminal`. */
  async authenticate(method: string): Promise<void> {
    const params: AuthenticateParams = { methodId: method };
    await this.rpc.request("authenticate", params);
  }

  newSession(cwd: string): Promise<SessionSetup> {
    const params: NewSessionParams = { cwd, mcpServers: [] };
    return this.rpc.request<SessionSetup>("session/new", params);
  }

  /** Goes on with a session; the agent sends what was said in it as updates first. */
  async loadSession(session: string, cwd: string): Promise<SessionSetup> {
    const params: OpenSessionParams = { sessionId: session, cwd, mcpServers: [] };
    const answer = await this.rpc.request<SessionSetup | null>("session/load", params);
    return answer ?? {};
  }

  /** Goes on with a session as it stands: the agent sends nothing of what was said. */
  async resumeSession(session: string, cwd: string): Promise<SessionSetup> {
    const params: OpenSessionParams = { sessionId: session, cwd, mcpServers: [] };
    const answer = await this.rpc.request<SessionSetup | null>("session/resume", params);
    return answer ?? {};
  }

  /** Has the agent let go of a session. One it no longer knows is closed already. */
  async closeSession(session: string): Promise<void> {
    const params: CloseSessionParams = { sessionId: session };
    try {
      await this.rpc.request("session/close", params);
    } catch (error) {
      if (!(error instanceof RpcFailure && error.code === NOT_FOUND)) throw error;
    }
  }

  /**
   * One page of the sessions the agent knows of, latest first: in a folder, or in every
   * folder where none is named. `cursor` is the `next` of the page before.
   */
  async listSessions(cwd?: string, cursor?: string): Promise<SessionPage> {
    const params: ListSessionsParams = {
      ...(cwd !== undefined ? { cwd } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
    };
    const answer = await this.rpc.request<{ sessions?: unknown; nextCursor?: unknown }>("session/list", params);
    const sessions = (Array.isArray(answer?.sessions) ? (answer.sessions as unknown[]) : []).filter(
      (one): one is SessionInfo =>
        typeof one === "object" &&
        one !== null &&
        typeof (one as SessionInfo).sessionId === "string" &&
        typeof (one as SessionInfo).cwd === "string",
    );
    const next = answer?.nextCursor;
    return {
      sessions: [...sessions].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")),
      ...(typeof next === "string" && next !== "" ? { next } : {}),
    };
  }

  async prompt(session: string, prompt: ContentBlock[]): Promise<Turned> {
    const params: PromptParams = { sessionId: session, prompt };
    const answer = await this.rpc.request<{ stopReason?: StopReason }>("session/prompt", params);
    return { reason: answer?.stopReason ?? "end_turn", ...tookOf(answer) };
  }

  cancel(session: string): void {
    this.rpc.notify("session/cancel", { sessionId: session });
  }

  setMode(session: string, mode: string): Promise<unknown> {
    const params: SetModeParams = { sessionId: session, modeId: mode };
    return this.rpc.request("session/set_mode", params);
  }

  setModel(session: string, model: string): Promise<unknown> {
    return this.rpc.request("session/set_model", { sessionId: session, modelId: model });
  }

  /** Sets one of the agent's options; the answer is all of them as they then stand. */
  async setConfig(session: string, option: string, value: string | boolean): Promise<ConfigOption[] | null> {
    const params: SetConfigParams =
      typeof value === "boolean"
        ? { sessionId: session, configId: option, type: "boolean", value }
        : { sessionId: session, configId: option, value };
    const answer = await this.rpc.request<{ configOptions?: ConfigOption[] } | null>(
      "session/set_config_option",
      params,
    );
    return Array.isArray(answer?.configOptions) ? answer.configOptions : null;
  }
}

/** The values of a choice an agent offers, groups flattened. */
export function valuesOf(option: ConfigOption): ConfigValue[] {
  const values: ConfigValue[] = [];
  for (const entry of option.options ?? []) {
    if ("options" in entry && Array.isArray(entry.options)) values.push(...entry.options);
    else if ("value" in entry) values.push(entry);
  }
  return values;
}
