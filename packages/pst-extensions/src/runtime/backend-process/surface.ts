import { createStorageMigration } from "pstdio-api-contracts";
import { isNavigationTarget } from "pstdio-api-contracts/extension-kernel";
import { exportAssetStageInput, importAssetStageInput } from "./asset-source";
import { openIterator } from "./iterator-lifetime";
import { prepareRecordModel, watchRecordModel } from "./record-model-lifetimes";
import { markCleanupFunction } from "./remote-markers";
import {
  lazyIterable,
  migrateNamespace,
  openHandle,
  storageMigrate,
  subscription,
  watchRecords,
} from "./surface-lifetimes";
import { localMember, scopeNamespace } from "./surface-local";

/**
 * The explicit allowlist of host capabilities a backend worker may reach. The host resolves every
 * worker call against it and the worker builds its context facade from the same description, so
 * the two sides agree on which members are values, synchronous factories or asynchronous calls.
 */
export type BackendSurface =
  /** A cloneable value copied into the worker when an invocation starts. */
  | { kind: "value" }
  /** Host-declared capability version, also available on synchronous factory results. */
  | { kind: "constant"; value: number }
  /** The invocation's host cancellation. The worker receives a local signal that the host aborts. */
  | { kind: "signal" }
  /** An asynchronous host method. The worker awaits the host's reply. */
  | { kind: "async" }
  | { kind: "asset-stage" }
  /** A one-way host method, such as logging. The worker does not wait for it. */
  | { kind: "notify"; check?: "navigationTarget" }
  /** A synchronous host method that returns a `{ close() }` handle, such as `storage.observe`. */
  | { kind: "subscribe" }
  /** A synchronous host method that returns an async iterable, such as `log.follow`. */
  | { kind: "iterate"; signalArg?: number }
  | { kind: "migrate"; projectId: string }
  | { kind: "records-migrate"; namespace: string[] }
  | { kind: "records-watch" }
  | { kind: "record-model-prepare" }
  | { kind: "record-model-watch" }
  | { kind: "object"; members: Record<string, BackendSurface> }
  /**
   * A synchronous host method that opens a live handle, such as `terminal.openSession` or
   * `process.spawn`. The worker returns its own handle at once and forwards each member to the
   * host's handle once it opens.
   */
  | { kind: "handle"; members: Record<string, HandleMember>; cleanupReserve?: "kill" }
  /** A synchronous scope selection, such as `storage.collection(name)`, evaluated for each host call. */
  | {
      kind: "factory";
      returns: BackendSurface;
      snapshotArguments?: boolean;
      /** Set on `storage.scope`: the project whose scopes the worker resolves for a local `records.id`. */
      scopeOf?: string;
    }
  /** A pure synchronous calculation the worker runs itself from host-provided data. Never a host call. */
  | { kind: "local"; name: "storageId" }
  | { kind: "local"; name: "recordId"; namespace: string[] }
  | { kind: "local"; name: "position"; deviceId: string }
  | { kind: "local"; name: "recordDerivedId"; namespace?: string[] }
  | { kind: "local"; name: "recordPosition"; deviceId: string }
  /** `records.id` of scoped storage. Its `storage.scope(...)` factory replaces it with the scope's namespace. */
  | { kind: "local"; name: "scopedRecordId" }
  | { kind: "local"; name: "fileUrl"; prefix: string }
  /** The middleware result constructors of ctx.commands, such as `continue()` and `patchParams(params)`. */
  | {
      kind: "local";
      name: "middlewareResult";
      type: "continue" | "patchParams" | "replaceParams" | "replaceInvocation" | "reject";
    };

/**
 * `id` is created in the worker, because the host's id arrives only after the handle opens, so it
 * differs from the host handle's id. `notify` and `async` members reach the host in call order;
 * `iterate` members have one consumer. `promise` members are the host handle's promises, such as
 * `exited`; they reject when the handle cannot open, for example because the backend stopped.
 */
export type HandleMember = "id" | "notify" | "async" | "iterate" | "promise";

/** One step from the context root: a property, or a factory call with its arguments. */
export type SurfaceStep = { name: string; args?: unknown[] };

export class SurfaceCallRejectedError extends Error {
  readonly code = "backend_call_rejected";
  constructor(path: SurfaceStep[]) {
    super(`Backend call is not allowed: ${path.map((step) => step.name).join(".") || "<root>"}`);
    this.name = "SurfaceCallRejectedError";
  }
}

const memberOf = (surface: BackendSurface, name: string) =>
  surface.kind === "object" && Object.hasOwn(surface.members, name) ? surface.members[name] : undefined;

export const surfaceAllowsCommandRejection = (surface: BackendSurface) => {
  const commands = memberOf(surface, "commands");
  const reject = commands && memberOf(commands, "reject");
  return reject?.kind === "local" && reject.name === "middlewareResult" && reject.type === "reject";
};

const methodOf = (target: unknown, name: string, path: SurfaceStep[]) => {
  const method = (target as Record<string, unknown> | null | undefined)?.[name];
  if (typeof method !== "function") throw new SurfaceCallRejectedError(path);
  return method as (...args: unknown[]) => unknown;
};

// Members the worker calls asynchronously and whose result it keeps locally, such as a subscription.
const ASYNC_METHODS = new Set<BackendSurface["kind"]>([
  "async",
  "subscribe",
  "iterate",
  "migrate",
  "records-migrate",
  "records-watch",
  "record-model-prepare",
  "record-model-watch",
  "asset-stage",
  "handle",
]);

const resolveCallMember = (surface: BackendSurface, path: SurfaceStep[], kind: "async" | "notify") => {
  let current = surface;
  for (const [index, step] of path.entries()) {
    const member = memberOf(current, step.name);
    if (!member) return;
    if (index === path.length - 1)
      return !step.args && (kind === "async" ? ASYNC_METHODS.has(member.kind) : member.kind === "notify")
        ? member
        : undefined;
    if (member.kind === "object" && !step.args) current = member;
    else if (member.kind === "factory" && step.args) current = member.returns;
    else return;
  }
};

/** Validates the complete path before evaluating any host factory or target method. */
export const resolveSurfaceCall = (
  root: unknown,
  surface: BackendSurface,
  path: SurfaceStep[],
  args: unknown[] | (() => unknown[]),
  kind: "async" | "notify",
) => {
  const member = resolveCallMember(surface, path, kind);
  if (!member) throw new SurfaceCallRejectedError(path);
  let target = root;
  for (const step of path.slice(0, -1))
    target = step.args
      ? methodOf(target, step.name, path).apply(target, step.args)
      : (target as Record<string, unknown>)[step.name];
  const last = path.at(-1)!;
  const method = methodOf(target, last.name, path);
  const supplied = typeof args === "function" ? args() : args;
  const input = member.kind === "asset-stage" ? [importAssetStageInput(supplied[0])] : supplied;
  if (member.kind === "iterate" && member.signalArg !== undefined)
    return openIterator(method.bind(target), input, member.signalArg);
  const result = method.apply(target, input);
  if (member.kind === "handle" && member.cleanupReserve && result && typeof result === "object") {
    // The host-declared stop can release work while regular calls fill the available capacity.
    const teardown = Object.getOwnPropertyDescriptor(result, member.cleanupReserve)?.value;
    if (typeof teardown === "function") markCleanupFunction(teardown);
  }
  return result;
};

/** The kind of member a path ends at, or undefined when the path is not part of the surface. */
export const surfaceMemberKind = (surface: BackendSurface, path: SurfaceStep[]) =>
  resolveCallMember(surface, path, "async")?.kind;

const valueKey = (path: string[]) => JSON.stringify(path);

/** Copies the surface's values from the host object. Factory results are created on demand instead. */
export const collectSurfaceValues = (root: unknown, surface: BackendSurface) => {
  const values: Record<string, unknown> = {};
  const visit = (target: unknown, current: BackendSurface, path: string[]) => {
    if (current.kind === "value") values[valueKey(path)] = target;
    if (current.kind !== "object" || target === null || typeof target !== "object") return;
    for (const [name, member] of Object.entries(current.members))
      visit((target as Record<string, unknown>)[name], member, [...path, name]);
  };
  visit(root, surface, []);
  return values;
};

export interface SurfaceFacadeChannel {
  call(path: SurfaceStep[], args: unknown[]): Promise<unknown>;
  notify(path: SurfaceStep[], args: unknown[]): void;
  signal: AbortSignal;
}

/** Builds the worker-side object for a surface. No I/O happens until an async member is called. */
export const createSurfaceFacade = (
  surface: BackendSurface,
  values: Record<string, unknown>,
  channel: SurfaceFacadeChannel,
): unknown => {
  const build = (current: BackendSurface, path: SurfaceStep[], valuePath: string[] | undefined): unknown => {
    switch (current.kind) {
      case "constant":
        return current.value;
      case "value":
        return valuePath ? values[valueKey(valuePath)] : undefined;
      case "signal":
        return channel.signal;
      case "async":
        return (...args: unknown[]) => channel.call(path, args);
      case "asset-stage":
        return async (input: Parameters<typeof exportAssetStageInput>[0]) =>
          channel.call(path, [exportAssetStageInput(input, channel.signal)]);
      case "notify":
        return (...args: unknown[]) => {
          // A one-way notification cannot return the host's synchronous validation error.
          if (current.check === "navigationTarget" && !isNavigationTarget(args[0]))
            throw new Error("Invalid navigation target.");
          channel.notify(path, args);
        };
      case "subscribe":
        return (...args: unknown[]) => subscription((input) => channel.call(path, input), args);
      case "iterate":
        return (...args: unknown[]) => lazyIterable(() => channel.call(path, args));
      case "records-watch":
        return (...args: unknown[]) => watchRecords((input) => channel.call(path, input), args);
      case "record-model-prepare":
        return (...args: unknown[]) => prepareRecordModel((input) => channel.call(path, input), args);
      case "record-model-watch":
        return (...args: unknown[]) => watchRecordModel((input) => channel.call(path, input), args, channel.signal);
      case "records-migrate":
        return (version: number, run: (previous: number, ids: object) => unknown) =>
          channel.call(path, [
            version,
            (previous: number) => run(previous, createStorageMigration([...current.namespace, version])),
          ]);
      case "migrate":
        return (version: number, run: (previous: number, migration: object) => unknown) =>
          storageMigrate(migrateNamespace(values[valueKey(["extensionId"])], current.projectId, path), (args) =>
            channel.call(path, args),
          )(version, run);
      case "handle":
        return (...args: unknown[]) => openHandle(channel.call(path, args), current.members);
      case "local":
        return localMember(current);
      case "factory":
        return (...args: unknown[]) => {
          const input = current.snapshotArguments ? structuredClone(args) : args;
          const steps = [...path.slice(0, -1), { name: path.at(-1)!.name, args: input }];
          const created = build(current.returns, steps, undefined) as { records?: Record<string, unknown> };
          if (current.scopeOf !== undefined && created.records) {
            // The same snapshot as the host path, so a later edit to the caller's selector changes neither.
            const namespace = scopeNamespace(current.scopeOf, input[0] as Parameters<typeof scopeNamespace>[1]);
            created.records.id = localMember({ kind: "local", name: "recordId", namespace });
          }
          return created;
        };
      case "object": {
        const facade: Record<string, unknown> = {};
        for (const [name, member] of Object.entries(current.members))
          facade[name] = build(member, [...path, { name }], valuePath && [...valuePath, name]);
        return facade;
      }
    }
  };
  return build(surface, [], []);
};
