// The plugin's own client held against the protocol's published types. Nothing here
// runs: it is checked by the compiler alone. What the client sends must be something
// the protocol takes, and what the protocol lets an agent send must be something the
// client reads.
import type {
  AuthenticateRequest,
  AuthMethod as SdkAuthMethod,
  CloseSessionRequest,
  InitializeRequest,
  InitializeResponse,
  ListSessionsRequest,
  ListSessionsResponse,
  LoadSessionRequest,
  LoadSessionResponse,
  NewSessionRequest,
  NewSessionResponse,
  PromptRequest,
  PromptResponse,
  RequestPermissionOutcome,
  RequestPermissionRequest,
  ResumeSessionRequest,
  ResumeSessionResponse,
  SessionConfigOption,
  SessionNotification,
  SetSessionConfigOptionRequest,
  SetSessionConfigOptionResponse,
  SetSessionModeRequest,
} from "@agentclientprotocol/sdk";
import type {
  PromptResponse as UnstablePromptResponse,
  SetSessionTitleRequest,
} from "@agentclientprotocol/sdk/unstable";

import type {
  AuthenticateParams,
  AuthMethod,
  CloseSessionParams,
  ConfigOption,
  Initialized,
  InitializeParams,
  ListSessionsParams,
  NewSessionParams,
  OpenSessionParams,
  PermissionOutcome,
  PermissionRequest,
  PromptParams,
  SessionInfo,
  SessionSetup,
  SessionUpdate,
  SetConfigParams,
  SetModeParams,
  SetTitleParams,
  StopReason,
} from "../src/host/acp.ts";

/** `true` where a value of the first type can be used as one of the second. */
type Fits<From, To> = [From] extends [To] ? true : false;
/** `true` for `any`, which fits everything and would make every check here pass. */
type IsAny<T> = 0 extends 1 & T ? true : false;
type Yes<T extends true> = T;
type No<T extends false> = T;

// The protocol's types are real ones: were they `any`, nothing below would mean a thing.
export type Real = [
  No<IsAny<InitializeRequest>>,
  No<IsAny<InitializeResponse>>,
  No<IsAny<SetSessionConfigOptionRequest>>,
  No<IsAny<SessionNotification>>,
  No<IsAny<SessionConfigOption>>,
  No<IsAny<SdkAuthMethod>>,
  No<IsAny<UnstablePromptResponse>>,
  // And the checks tell a wrong shape from a right one.
  No<Fits<{ sessionId: number }, CloseSessionRequest>>,
  No<Fits<{ sessionId: string; configId: string; type: "boolean"; value: number }, SetSessionConfigOptionRequest>>,
];

// What the client asks.
export type Asked = [
  Yes<Fits<InitializeParams, InitializeRequest>>,
  Yes<Fits<AuthenticateParams, AuthenticateRequest>>,
  Yes<Fits<NewSessionParams, NewSessionRequest>>,
  Yes<Fits<OpenSessionParams, LoadSessionRequest>>,
  Yes<Fits<OpenSessionParams, ResumeSessionRequest>>,
  Yes<Fits<CloseSessionParams, CloseSessionRequest>>,
  Yes<Fits<SetTitleParams, SetSessionTitleRequest>>,
  Yes<Fits<ListSessionsParams, ListSessionsRequest>>,
  Yes<Fits<PromptParams, PromptRequest>>,
  Yes<Fits<SetModeParams, SetSessionModeRequest>>,
  Yes<Fits<SetConfigParams, SetSessionConfigOptionRequest>>,
  Yes<Fits<PermissionOutcome, RequestPermissionOutcome>>,
];

// What an agent answers and says, as the client reads it.
export type Answered = [
  Yes<Fits<InitializeResponse, Initialized>>,
  Yes<Fits<SdkAuthMethod, AuthMethod>>,
  Yes<Fits<NewSessionResponse, SessionSetup>>,
  Yes<Fits<LoadSessionResponse, SessionSetup>>,
  Yes<Fits<ResumeSessionResponse, SessionSetup>>,
  Yes<Fits<ListSessionsResponse["sessions"][number], SessionInfo>>,
  Yes<Fits<PromptResponse["stopReason"], StopReason>>,
  // A turn's tokens are read by these names, which the protocol has not settled yet.
  Yes<
    Fits<
      "inputTokens" | "outputTokens" | "totalTokens" | "thoughtTokens" | "cachedReadTokens" | "cachedWriteTokens",
      keyof NonNullable<UnstablePromptResponse["usage"]>
    >
  >,
  Yes<Fits<SessionConfigOption, ConfigOption>>,
  Yes<Fits<SetSessionConfigOptionResponse["configOptions"], ConfigOption[]>>,
  Yes<Fits<RequestPermissionRequest, PermissionRequest>>,
  Yes<Fits<SessionNotification["update"], SessionUpdate>>,
];

// The client takes any update, and passes over a kind it does not know; so each kind it
// does read is held against the protocol's by itself.
type Theirs<Kind extends string> = Extract<SessionNotification["update"], { sessionUpdate: Kind }>;
type Ours<Kind extends string> = Extract<SessionUpdate, { sessionUpdate: Kind }>;
type Read<Kind extends string> = [Theirs<Kind>] extends [never] ? false : Fits<Theirs<Kind>, Ours<Kind>>;

export type Told = [
  Yes<Read<"user_message_chunk">>,
  Yes<Read<"agent_message_chunk">>,
  Yes<Read<"agent_thought_chunk">>,
  Yes<Read<"tool_call">>,
  Yes<Read<"tool_call_update">>,
  Yes<Read<"plan">>,
  Yes<Read<"available_commands_update">>,
  Yes<Read<"current_mode_update">>,
  Yes<Read<"config_option_update">>,
  Yes<Read<"session_info_update">>,
  Yes<Read<"usage_update">>,
  // A kind neither side has is not read, which is what `Read` says of it.
  No<Read<"no_such_update">>,
];
