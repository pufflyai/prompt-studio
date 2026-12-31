import type {
  HarnessCommandContext,
  HarnessCommandDiscoveryContext,
  HarnessCommandState,
  HarnessOperation,
  PreparedHarnessOperation,
} from "../../harness-commands";

export type {
  HarnessCommandContext,
  HarnessCommandDiscoveryContext,
  HarnessCommandState,
  HarnessOperation,
  HarnessOperationResult,
  PreparedHarnessOperation,
} from "../../harness-commands";

import type { AgentModel } from "../../agents";
import type {
  AgentCapability,
  HarnessGenerateTextInput,
  HarnessMessagesInput,
  HarnessReattachInput,
  HarnessRecoveryInput,
  HarnessRecoveryResult,
  HarnessResumeInput,
  HarnessSession,
  HarnessStartInput,
} from "../../harness";
import type {
  HarnessAuthentication,
  HarnessAuthenticationChannel,
  HarnessAuthenticationInput,
} from "../../harness-authentication";
import type { SessionMessage } from "../../session-messages";
import type { Localizable } from "../l10n";
import type { ExtensionConnectionsApi, ExtensionLoggerApi } from "./connections";
import type { ExtensionNetApi, ExtensionProcessApi } from "./context";
import type { ContributionDefinition } from "./contribution-identity";
import type { MaybePromise } from "./json";
import type { BooleanParam, ParamOption, SelectParam } from "./params";
import type { ExtensionTargetFilesApi } from "./process-spawn";

export type { AgentModel } from "../../agents";
export type {
  AgentCapability,
  ApprovalRequest,
  ApprovalResponse,
  HarnessApprovalChannel,
  HarnessAttachment,
  HarnessBackgroundTask,
  HarnessEventSink,
  HarnessExit,
  HarnessExitStatus,
  HarnessGenerateTextInput,
  HarnessMessagesInput,
  HarnessParams,
  HarnessParamValue,
  HarnessQuestion,
  HarnessQuestionChannel,
  HarnessQuestionOption,
  HarnessQuestionReplyError,
  HarnessQuestionRequest,
  HarnessReattachInput,
  HarnessRecoveryInput,
  HarnessRecoveryResult,
  HarnessResumeInput,
  HarnessSession,
  HarnessStartInput,
  HarnessSteeringInput,
  HarnessSteeringResult,
  HarnessTurnChannel,
  JsonPatch,
  QuestionResponse,
  TimeoutStrategy,
} from "../../harness";
export type {
  ErrorPart,
  FilePart,
  LoadingPart,
  PatchPart,
  ReasoningPart,
  SessionMessage,
  SessionMessagePart,
  SessionMessageRole,
  StepFinishPart,
  StepStartPart,
  TextPart,
  TokenUsagePart,
  ToolPart,
  ToolPartActionType,
  ToolPartStatus,
} from "../../session-messages";

/**
 * Host context a harness runs against. A structural subset of ExtensionContextBase,
 * so richer host APIs can be passed without a contract change.
 */
export interface HarnessContext {
  /** Present when the harness runs on behalf of a project session. */
  projectId?: string;
  extensionId: string;
  /** Extension package name. */
  name: string;
  process: ExtensionProcessApi;
  net: ExtensionNetApi;
  connections: ExtensionConnectionsApi;
  logger: ExtensionLoggerApi;
  state: HarnessStateApi;
  /** Reads files on a session's workspace target, such as native history. */
  targetFiles: ExtensionTargetFilesApi;
}

export type HarnessSessionListInput = Omit<HarnessMessagesInput, "agentSessionId"> & { cursor?: string };
export type HarnessSessionPage = {
  sessions: { agentSessionId: string; title?: string; updatedAt?: string }[];
  nextCursor?: string;
};

export interface HarnessStateApi {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set<T = unknown>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface HarnessDetectionResult {
  available: boolean;
  version?: string;
  reason?: string;
}

export type {
  HarnessAuthentication,
  HarnessAuthenticationChannel,
  HarnessAuthenticationInput,
  HarnessAuthenticationPrompt,
  HarnessAuthenticationProvider,
} from "../../harness-authentication";
/** Where the harness's agent discovers skills. Paths are relative to the repo (dir) and home (globalDir). */
export interface HarnessSkillsLayout {
  dir: string;
  /** Defaults to `dir` when omitted. */
  globalDir?: string;
}

/** A reattach error is permanent unless the provider explicitly marks it retryable. */
export type RetryableHarnessReattachError = Error & { readonly retryable: true };

export type HarnessParamDescriptor = (
  | (Omit<SelectParam, "options" | "allowCustomValues"> & { options: ParamOption[] })
  | BooleanParam
) & {
  /** Commands own this parameter's composer control instead of an inline parameter picker. */
  control?: "command";
};
export type HarnessParamsSchema = Record<string, HarnessParamDescriptor>;

/**
 * An agent harness contributed by an extension. The host injects the event sink
 * (and approval channel) and owns the session lifecycle: timeouts, persistence,
 * and status transitions are keyed off the returned HarnessSession.
 */
export interface HarnessProvider extends ContributionDefinition<"harness"> {
  label: Localizable<string>;
  /** Native commands and optional mode presentation. Older harnesses may omit both methods. */
  getCommandState?(ctx: HarnessContext, input: HarnessCommandDiscoveryContext): MaybePromise<HarnessCommandState>;
  /** Complete native command/mode changes for this session. Session parameter changes are observed by the host.
   * Install before discovery. Return a cleanup; omit only when native discovery needs bounded recovery. */
  watchCommandState?(
    ctx: HarnessContext,
    input: HarnessCommandDiscoveryContext,
    changed: () => void,
  ): MaybePromise<() => void>;
  /** Validate and describe execution needs without performing a mutation. */
  prepareOperation?(
    ctx: HarnessContext,
    input: HarnessCommandContext,
    operation: HarnessOperation,
  ): MaybePromise<PreparedHarnessOperation>;
  /** Declares skill directories so the host installs project skills for this agent. Absent = no skill setup. */
  skills?: HarnessSkillsLayout;
  /** Discrete run params the host can render, persist as defaults, validate, and pass to start/resume. */
  params?: HarnessParamsSchema;
  /** Defaults to required. Optional harnesses can run against remote workspace execution targets. */
  cwdRequirement?: "required" | "optional";
  capabilities(ctx: HarnessContext): MaybePromise<AgentCapability[]>;
  detect?(ctx: HarnessContext): MaybePromise<HarnessDetectionResult>;
  /** Fresh account state, independent of cached CLI availability. Never returns credentials. */
  getAuthentication?(ctx: HarnessContext, input?: { model?: string }): MaybePromise<HarnessAuthentication>;
  /** Runs a provider-owned account flow. Sensitive replies never enter command events or chat history. */
  authenticate?(
    ctx: HarnessContext,
    input: HarnessAuthenticationInput,
    channel: HarnessAuthenticationChannel,
  ): MaybePromise<void>;
  listModels?(ctx: HarnessContext): MaybePromise<AgentModel[]>;
  start(ctx: HarnessContext, input: HarnessStartInput): MaybePromise<HarnessSession>;
  resume(ctx: HarnessContext, input: HarnessResumeInput): MaybePromise<HarnessSession>;
  /**
   * Answer one prompt outside any session. Give the model no tools, project files or project
   * instructions, and leave no native history. Omit when the agent cannot guarantee that.
   */
  generateText?(ctx: HarnessContext, input: HarnessGenerateTextInput): MaybePromise<{ text: string }>;
  /** Copy native history without starting a turn. Include history through `messageId` when provided. Never reuse the source ID. */
  fork?(
    ctx: HarnessContext,
    input: HarnessCommandContext & { agentSessionId: string; messageId?: string },
  ): MaybePromise<{ agentSessionId: string }>;
  /** Re-bind after a host restart. Throw a `RetryableHarnessReattachError` only when another attempt may succeed. */
  reattach?(ctx: HarnessContext, input: HarnessReattachInput): MaybePromise<HarnessSession>;
  /** Discover resumable history in this folder without starting a turn. Omit for import by ID only. */
  listSessions?(ctx: HarnessContext, input: HarnessSessionListInput): MaybePromise<HarnessSessionPage>;
  getMessages?(ctx: HarnessContext, input: HarnessMessagesInput): MaybePromise<SessionMessage[]>;
  recoverMessages?(ctx: HarnessContext, input: HarnessRecoveryInput): MaybePromise<HarnessRecoveryResult>;
  /**
   * Release idle local resources for one host session without deleting history or
   * stopping remote work. The host calls this after all tabs close and the session
   * has been unused for 30 minutes. Return true when released (including an already
   * released session), or false while native work or delivery is still uncertain.
   * A later start/resume or command must recreate resources as needed. Active runs,
   * pending answers and in-flight commands keep their host ownership throughout.
   */
  releaseSession?(ctx: HarnessContext, input: { sessionId: string }): MaybePromise<boolean>;
  /**
   * Release workers and connections owned by this provider in ctx.projectId's scope
   * (or the host scope when projectId is absent). The host starts cleanup on source
   * reload, removal, and project disablement, and awaits it before replacement
   * workers or host shutdown. Turn completion does not
   * call this method. Stop pending startup and active runs, settle their done
   * promises, and await resource termination without deleting native history.
   * A later host lifecycle may use the provider again, so allow fresh resources.
   */
  dispose?(ctx: HarnessContext): MaybePromise<void>;
}
