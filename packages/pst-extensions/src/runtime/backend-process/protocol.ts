import { validatedCommandOutcomeSchema } from "pstdio-api-contracts";
import type { CommandFailureDetails } from "pstdio-api-contracts/extension-kernel";
import type { BackendSurface, SurfaceStep } from "./surface";

/** Raised to every caller waiting on a worker that exited or was retired. Never replayed. */
export class BackendUnavailableError extends Error {
  readonly code = "backend_unavailable";
  constructor(message: string) {
    super(message);
    this.name = "BackendUnavailableError";
  }
}

export class ExtensionDefinitionMismatchError extends BackendUnavailableError {
  constructor(readonly extensionId: string) {
    super(`Extension ${extensionId} reported a different definition than when it was loaded. Reload the extension.`);
    this.name = "ExtensionDefinitionMismatchError";
  }
}

// Kept beside the error, so neither extension code nor a serialized error can claim a stop.
const backendStops = new WeakMap<object, () => Promise<void>>();

export const recordBackendStop = (error: BackendUnavailableError, stop: () => Promise<void>) => {
  backendStops.set(error, stop);
  return error;
};

/** Waits until the worker behind this error has stopped. Returns false when the error names no worker stop. */
export const waitForBackendStop = async (error: unknown) => {
  const stop = typeof error === "object" && error !== null ? backendStops.get(error) : undefined;
  if (!stop) return false;
  await stop();
  return true;
};

/** Both sides reject messages of another version instead of guessing their meaning. */
export const BACKEND_PROTOCOL_VERSION = 1;
export const BACKEND_STOP_GRACE_MS = 2_000;

export interface SerializedBackendError {
  name: string;
  message: string;
  code?: string;
  retryable?: true;
  causes?: { message: string; stack?: string; code?: string }[];
  stack?: string;
  /** Primitive flags and fields used by callers, such as questionRejected or status. */
  data?: Record<string, ErrorDataValue>;
}

type ErrorDataValue = string | number | boolean | null;

const RESERVED_ERROR_KEYS = new Set([
  "name",
  "message",
  "stack",
  "code",
  "retryable",
  "cause",
  "__proto__",
  "constructor",
  "prototype",
]);

const isErrorDataValue = (value: unknown): value is ErrorDataValue =>
  value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean";

// Callers branch on flags an error carries, such as a harness's `questionRejected`, so they cross too.
const errorData = (error: object) => {
  const entries = Object.entries(error).filter(
    ([key, value]) => !RESERVED_ERROR_KEYS.has(key) && isErrorDataValue(value),
  );
  return entries.length ? { data: Object.fromEntries(entries) } : {};
};

type Settled = { ok: true; value: unknown } | { ok: false; error: SerializedBackendError };
type InvocationResult = Settled & { rejection?: CommandFailureDetails };

export type HostToWorkerMessage = { v: typeof BACKEND_PROTOCOL_VERSION } & (
  | { type: "load"; entryPath: string }
  | {
      type: "invoke";
      invocationId: string;
      handlerId: string;
      surface: BackendSurface;
      values: Record<string, unknown>;
      args: unknown[];
    }
  | { type: "cancel"; invocationId: string; reason: SerializedBackendError }
  | { type: "discard"; invocationId: string }
  | ({ type: "reply"; invocationId: string; requestId: string } & Settled)
  /** Calls a function the worker passed to the host during this invocation. */
  | {
      type: "fn-call";
      invocationId: string;
      requestId: string;
      fnId: string;
      args: unknown[];
      /** Work started by this callback uses the invocation context and can outlive the callback reply. */
      invocationOwned?: true;
    }
  | { type: "ping"; seq: number }
  | { type: "hold-group" }
  | { type: "release"; invocationId: string; fnIds: string[] }
);

export type WorkerToHostMessage = { v: typeof BACKEND_PROTOCOL_VERSION } & (
  | { type: "ready" }
  | ({ type: "loaded"; rss: number } & Settled)
  | ({ type: "result"; invocationId: string } & InvocationResult)
  | { type: "call"; invocationId: string; requestId: string; path: SurfaceStep[]; args: unknown[]; within?: string }
  | { type: "notify"; invocationId: string; path: SurfaceStep[]; args: unknown[]; within?: string }
  /** Calls a function the host passed to the worker during this invocation. */
  | { type: "fn-call"; invocationId: string; requestId: string; fnId: string; args: unknown[]; within?: string }
  | ({ type: "reply"; invocationId: string; requestId: string } & Settled)
  | { type: "pong"; seq: number; rss: number }
  | { type: "group-anchor"; pid: number | null }
  | { type: "release"; invocationId: string; fnIds: string[] }
);

/** Marks a function in the definition the worker reports. Only the worker can run it. */
export const HANDLER_MARKER = "$pstdioBackendHandler";
export type BackendHandlerRef = { [HANDLER_MARKER]: string };

export const isBackendHandlerRef = (value: unknown): value is BackendHandlerRef =>
  typeof value === "object" && value !== null && typeof (value as Record<string, unknown>)[HANDLER_MARKER] === "string";

const describeErrorValue = (value: unknown) => {
  try {
    return String(value);
  } catch {
    return "The extension backend threw a value that has no text.";
  }
};

// A result the other side cannot parse leaves its caller waiting, so only send valid error fields.
export const serializeBackendError = (error: unknown): SerializedBackendError => {
  try {
    if (!(error instanceof Error)) return { name: "Error", message: describeErrorValue(error) };
    const { name, message, stack, code, retryable } = error as Error & { code?: unknown; retryable?: unknown };
    return {
      name: typeof name === "string" ? name : "Error",
      message: typeof message === "string" ? message : describeErrorValue(message),
      ...(typeof stack === "string" ? { stack } : {}),
      ...(typeof code === "string" ? { code } : {}),
      ...(retryable === true ? { retryable: true } : {}),
      ...errorData(error),
    };
  } catch {
    return { name: "Error", message: "The extension backend threw a value that could not be read." };
  }
};

// Only return causes from the worker. Host service internals stay on the host.
export const serializeWorkerFailure = (value: unknown) => {
  const serialized = serializeBackendError(value);
  const seen = new Set<unknown>([value]);
  let error = value;
  try {
    while (error instanceof Error && error.cause !== undefined && !seen.has(error.cause) && seen.size < 32) {
      error = error.cause;
      seen.add(error);
      const { message, stack, code } = serializeBackendError(error);
      serialized.causes ??= [];
      serialized.causes.push({ message, stack, code });
    }
  } catch {
    /* A throwing cause getter must not strand the caller. */
  }
  return serialized;
};

export const deserializeBackendError = (serialized: SerializedBackendError) => {
  const error = new Error(serialized.message) as Error & { code?: string; retryable?: true };
  if (serialized.causes?.length)
    error.cause = serialized.causes.reduceRight<unknown>(
      (inner, { message, stack, code }) => ({ message, stack, code, cause: inner }),
      undefined,
    );
  error.name = serialized.name;
  if (serialized.stack) error.stack = serialized.stack;
  if (serialized.code) error.code = serialized.code;
  if (serialized.retryable === true) error.retryable = true;
  for (const [key, value] of Object.entries(serialized.data ?? {}))
    if (!RESERVED_ERROR_KEYS.has(key) && isErrorDataValue(value))
      Object.defineProperty(error, key, { value, enumerable: true, writable: true, configurable: true });
  return error;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// Use the public outcome schema for transferable details and discard unrelated fields.
export const transferableCommandRejection = (value: unknown) => {
  if (!isRecord(value)) return;
  try {
    const outcome = validatedCommandOutcomeSchema.safeParse({ ...value, ok: false, status: "rejected" });
    if (!outcome.success || outcome.data.status !== "rejected") return;
    const { ok: _ok, status: _status, ...details } = outcome.data;
    return details;
  } catch {
    // Malformed details must still settle the invocation as an ordinary error.
  }
};

const optionalString = (value: unknown) => value === undefined || typeof value === "string";

const isError = (value: unknown) =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.message === "string" &&
  optionalString(value.code) &&
  (value.retryable === undefined || value.retryable === true) &&
  optionalString(value.stack) &&
  (value.causes === undefined ||
    (Array.isArray(value.causes) &&
      value.causes.length < 32 &&
      value.causes.every(
        (cause) =>
          isRecord(cause) &&
          typeof cause.message === "string" &&
          optionalString(cause.stack) &&
          optionalString(cause.code),
      ))) &&
  (value.data === undefined || (isRecord(value.data) && Object.values(value.data).every(isErrorDataValue)));

const isSettled = (message: Record<string, unknown>) =>
  message.ok === true || (message.ok === false && isError(message.error));

const isPath = (value: unknown) =>
  Array.isArray(value) &&
  value.every(
    (step) => isRecord(step) && typeof step.name === "string" && (step.args === undefined || Array.isArray(step.args)),
  );

type Message = Record<string, unknown>;
const isString = (value: unknown) => typeof value === "string";

const isRss = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

const workerMessageChecks: Record<string, (message: Message) => boolean> = {
  ready: () => true,
  loaded: (message) => isSettled(message) && isRss(message.rss),
  result: (message) => isString(message.invocationId) && isSettled(message),
  call: (message) =>
    isString(message.invocationId) &&
    isString(message.requestId) &&
    isPath(message.path) &&
    Array.isArray(message.args) &&
    optionalString(message.within),
  "fn-call": (message) =>
    isString(message.invocationId) &&
    isString(message.requestId) &&
    isString(message.fnId) &&
    Array.isArray(message.args) &&
    optionalString(message.within),
  reply: (message) => isString(message.invocationId) && isString(message.requestId) && isSettled(message),
  notify: (message) =>
    isString(message.invocationId) &&
    isPath(message.path) &&
    Array.isArray(message.args) &&
    optionalString(message.within),
  release: (message) => isString(message.invocationId) && Array.isArray(message.fnIds) && message.fnIds.every(isString),
  pong: (message) => Number.isSafeInteger(message.seq) && isRss(message.rss),
  "group-anchor": (message) =>
    message.pid === null || (typeof message.pid === "number" && Number.isSafeInteger(message.pid) && message.pid > 1),
};

/** Validates what the worker sends. The host never trusts its shape or its claimed identity. */
export const parseWorkerMessage = (message: unknown): WorkerToHostMessage | undefined => {
  if (!isRecord(message) || message.v !== BACKEND_PROTOCOL_VERSION || !isString(message.type)) return;
  const check = Object.hasOwn(workerMessageChecks, message.type) ? workerMessageChecks[message.type] : undefined;
  if (!check?.(message)) return;
  if (message.type === "result") {
    return {
      ...message,
      rejection: message.ok === false ? transferableCommandRejection(message.rejection) : undefined,
    } as Extract<WorkerToHostMessage, { type: "result" }>;
  }
  return message as WorkerToHostMessage;
};
