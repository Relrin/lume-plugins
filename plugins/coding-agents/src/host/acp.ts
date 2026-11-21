/**
 * The Agent Client Protocol, from the client's side: the messages this plugin sends an
 * agent and the ones it takes from it, over an `RpcPeer`. Only what the plugin uses is
 * written down here; an agent may send more, which is passed over.
 *
 * The plugin offers the agent neither its files nor a terminal: an agent reads, writes
 * and runs by itself, in the folder its session was given.
 */

import { RpcFailure, RpcPeer, unsupported } from "./rpc.ts";

/** The protocol's version this client speaks. */
export const PROTOCOL = 1;

export type ContentBlock =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string; uri?: string }
  | { type: "audio"; data: string; mimeType: string }
  | { type: "resource_link"; uri: string; name: string; mimeType?: string; title?: string }
  | { type: "resource"; resource: { uri: string; text?: string; blob?: string; mimeType?: string } };

export type ToolCallContent =
  | { type: "content"; content: ContentBlock }
  | { type: "diff"; path: string; oldText?: string | null; newText: string }
  | { type: "terminal"; terminalId: string };

export interface ToolCallFields {
  toolCallId: string;
  title?: string | null;
  kind?: string | null;
  status?: "pending" | "in_progress" | "completed" | "failed" | null;
  content?: ToolCallContent[] | null;
  locations?: { path: string; line?: number | null }[] | null;
  rawInput?: unknown;
  rawOutput?: unknown;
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

export interface Initialized {
  protocolVersion: number;
  agentCapabilities?: {
    loadSession?: boolean;
    promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean };
    sessionCapabilities?: { list?: unknown; resume?: unknown } | null;
  };
  agentInfo?: { name?: string; title?: string; version?: string } | null;
  authMethods?: { id: string; name: string; description?: string | null }[];
}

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

export type StopReason = "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled";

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
    const answer = await this.rpc.request<Initialized>("initialize", {
      protocolVersion: PROTOCOL,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: client,
    });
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

  get takesImages(): boolean {
    return this.info?.agentCapabilities?.promptCapabilities?.image === true;
  }

  get takesResources(): boolean {
    return this.info?.agentCapabilities?.promptCapabilities?.embeddedContext === true;
  }

  newSession(cwd: string): Promise<SessionSetup> {
    return this.rpc.request<SessionSetup>("session/new", { cwd, mcpServers: [] });
  }

  /** Goes on with a session; the agent sends what was said in it as updates first. */
  async loadSession(session: string, cwd: string): Promise<SessionSetup> {
    const answer = await this.rpc.request<SessionSetup | null>("session/load", {
      sessionId: session,
      cwd,
      mcpServers: [],
    });
    return answer ?? {};
  }

  /** The sessions the agent knows of in a folder, latest first. */
  async listSessions(cwd: string): Promise<SessionInfo[]> {
    const answer = await this.rpc.request<{ sessions?: SessionInfo[] }>("session/list", { cwd });
    const sessions = Array.isArray(answer?.sessions) ? answer.sessions : [];
    return [...sessions].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  }

  async prompt(session: string, prompt: ContentBlock[]): Promise<StopReason> {
    const answer = await this.rpc.request<{ stopReason?: StopReason }>("session/prompt", {
      sessionId: session,
      prompt,
    });
    return answer?.stopReason ?? "end_turn";
  }

  cancel(session: string): void {
    this.rpc.notify("session/cancel", { sessionId: session });
  }

  setMode(session: string, mode: string): Promise<unknown> {
    return this.rpc.request("session/set_mode", { sessionId: session, modeId: mode });
  }

  setModel(session: string, model: string): Promise<unknown> {
    return this.rpc.request("session/set_model", { sessionId: session, modelId: model });
  }

  async setConfig(session: string, option: string, value: string): Promise<ConfigOption[] | null> {
    const answer = await this.rpc.request<{ configOptions?: ConfigOption[] } | null>(
      "session/set_config_option",
      { sessionId: session, configId: option, value },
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
