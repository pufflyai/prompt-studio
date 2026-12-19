import type { Localizable } from "../l10n";
import type { WorkbenchAttachmentTarget } from "../workbench-targets";
import type { ContributionRef } from "./contribution-identity";
import type { JsonObject, JsonValue, Struct } from "./json";
import type { NavigationTarget } from "./navigation-target";
import type { ParamObjectSchema } from "./params";
import type { ResourceRef } from "./resources";
import type { SlotInvocationContext } from "./slots";

export type CommandSource = "cli" | "dashboard" | "api" | "schedule" | "event" | "automation" | "command-panel";

export interface CommandRef<TParams extends Struct = Struct, TResult = unknown> extends ContributionRef<"command"> {
  params?: TParams;
  result?: TResult;
}

/**
 * A command shape that many extensions can implement. The owner extension publishes it,
 * implementers list it in `implements`, and consumers pass it to `ctx.commands.discover`.
 * Build it with `contractRef.forExtension`. A breaking change needs a new id.
 */
export interface ImplementedContract<
  TParams extends Struct = Struct,
  TResult = unknown,
  TKeys extends PropertyKey = keyof TParams,
> {
  /** The owning extension. A contract always belongs to one extension. */
  readonly extensionId: string;
  readonly kind: "contract";
  readonly id: string;
  /** When present, the host checks that implementers declare these params with the same types. */
  readonly schema?: ParamObjectSchema;
  /** Type only. Implementers must accept these params. */
  readonly params?: TParams;
  /** Require the implementation to declare every parameter, even for an empty schema. */
  readonly paramNames?: TKeys;
  /** Type only. Implementers must return a value assignable to `TResult`. */
  readonly acceptsResult?: (result: TResult) => void;
}

/** A provider may return a subtype, but consumers must handle every promised result. */
export interface ContractRef<P extends Struct = Struct, R = unknown, K extends PropertyKey = keyof P>
  extends ImplementedContract<P, R, K> {
  readonly result?: R;
}

/** A command from an enabled extension that implements a contract. */
export interface CommandImplementation<TParams extends Struct = Struct, TResult = unknown> {
  /** Pass it to `ctx.commands.execute`. */
  command: CommandRef<TParams, TResult> & { readonly extensionId: string };
  extensionId: string;
  /** The extension's display name, or its package name. */
  extensionName: string;
  title: Localizable<string>;
  description?: Localizable<string>;
}

export interface CommandTarget<TParams extends Struct = Struct> {
  command: CommandRef<TParams, unknown>;
  params?: TParams;
}

export interface SerializedError {
  name?: string;
  message: string;
  stack?: string;
  cause?: JsonValue;
}

export interface WorkbenchAttachmentInvocationContext {
  target: WorkbenchAttachmentTarget;
  mode?: string;
  projectId?: string;
  resource?: ResourceRef;
}

export interface CommandInvocation<TParams extends Struct = Struct> {
  params: TParams;
  resource?: ResourceRef;
  attachment?: WorkbenchAttachmentInvocationContext;
  slot?: SlotInvocationContext;
  metadata?: JsonObject;
}

export interface CommandContinue {
  type: "continue";
}

export interface CommandPatchParams<TParams extends Struct = Struct> {
  type: "patchParams";
  params: Partial<TParams>;
}

export interface CommandReplaceParams<TParams extends Struct = Struct> {
  type: "replaceParams";
  params: TParams;
}

export interface CommandReplaceInvocation<TParams extends Struct = Struct> {
  type: "replaceInvocation";
  invocation: CommandInvocation<TParams>;
}

export interface CommandFailureDetails {
  code?: string;
  reason: string;
  data?: JsonObject;
  cause?: JsonValue;
  error?: SerializedError;
  notices?: CommandNotice[];
  diagnostics?: CommandDiagnostic[];
}

export interface CommandReject extends CommandFailureDetails {
  type: "reject";
}

export type CommandMiddlewareResult<TParams extends Struct = Struct> =
  // biome-ignore lint/suspicious/noConfusingVoidType: middleware handlers may return nothing
  | void
  | CommandContinue
  | CommandPatchParams<TParams>
  | CommandReplaceParams<TParams>
  | CommandReplaceInvocation<TParams>
  | CommandReject;

export interface CommandNotice {
  type: "info" | "success" | "warning" | "error";
  title?: string;
  message: string;
  metadata?: JsonObject;
}

export interface CommandDiagnostic {
  code: string;
  message: string;
  severity: "info" | "warning" | "error";
  extensionId?: string;
  commandId?: string;
  metadata?: JsonObject;
}

export type CommandOutcome<TResult = unknown> =
  | {
      ok: true;
      status: "success";
      value: TResult;
      navigationRequests?: NavigationTarget[];
      notices?: CommandNotice[];
      diagnostics?: CommandDiagnostic[];
    }
  | (CommandFailureDetails & {
      ok: false;
      status: "rejected";
    })
  | (CommandFailureDetails & {
      ok: false;
      status: "error";
    });

export interface CommandHelpersApi {
  execute<TParams extends Struct = Struct, TResult = unknown>(
    command: CommandRef<TParams, TResult>,
    invocation: CommandInvocation<TParams>,
  ): Promise<CommandOutcome<TResult>>;

  continue(): CommandContinue;
  patchParams<TParams extends Struct = Struct>(params: Partial<TParams>): CommandPatchParams<TParams>;
  replaceParams<TParams extends Struct = Struct>(params: TParams): CommandReplaceParams<TParams>;
  replaceInvocation<TParams extends Struct = Struct>(
    invocation: CommandInvocation<TParams>,
  ): CommandReplaceInvocation<TParams>;
  reject(input: Omit<CommandReject, "type">): CommandReject;
  /**
   * Commands from enabled extensions in this project that implement the contract,
   * including the caller's own. Sorted by extension id, then command id.
   */
  discover<TParams extends Struct = Struct, TResult = unknown>(
    contract: ContractRef<TParams, TResult>,
  ): Promise<CommandImplementation<TParams, TResult>[]>;
}

export interface CommandRequestedEvent<TParams extends Struct = Struct> {
  commandId: string;
  invocationId: string;
  source?: CommandSource;
  params: TParams;
  resource?: ResourceRef;
}

export interface CommandStartedEvent<TParams extends Struct = Struct> extends CommandRequestedEvent<TParams> {}

export interface CommandCompletedEvent<TParams extends Struct = Struct, TResult = unknown>
  extends CommandStartedEvent<TParams> {
  result: TResult;
  elapsedMs: number;
}

export interface CommandRejectedEvent<TParams extends Struct = Struct> extends CommandRequestedEvent<TParams> {
  code?: string;
  reason: string;
  data?: JsonObject;
}

export interface CommandFailedEvent<TParams extends Struct = Struct> extends CommandRequestedEvent<TParams> {
  code?: string;
  reason: string;
  error?: SerializedError;
  elapsedMs: number;
}

export type CommandLifecyclePhase = "requested" | "started" | "completed" | "rejected" | "failed";

export type CommandLifecycleEventPayload<
  TPhase extends CommandLifecyclePhase,
  TParams extends Struct = Struct,
  TResult = unknown,
> = TPhase extends "requested"
  ? CommandRequestedEvent<TParams>
  : TPhase extends "started"
    ? CommandStartedEvent<TParams>
    : TPhase extends "completed"
      ? CommandCompletedEvent<TParams, TResult>
      : TPhase extends "rejected"
        ? CommandRejectedEvent<TParams>
        : CommandFailedEvent<TParams>;
