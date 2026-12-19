import { createStorageId, createStorageMigration, createStoragePositions } from "pstdio-api-contracts";
import { between } from "pstdio-records/positions";
import { createCommandRejection } from "../runner/command-rejection";
import type { BackendSurface } from "./surface";

type StorageScope = { type: string; id?: string; resource?: { id?: string } };

type MiddlewareResultType = "continue" | "patchParams" | "replaceParams" | "replaceInvocation" | "reject";

// Mirrors the runner's command helpers (runner/context.ts buildCommandsApi).
const middlewareResult = (type: MiddlewareResultType) => {
  if (type === "continue") return () => ({ type });
  if (type === "patchParams" || type === "replaceParams") return (params: unknown) => ({ type, params });
  if (type === "replaceInvocation") return (invocation: unknown) => ({ type, invocation });
  return createCommandRejection;
};

export const localMember = (surface: Extract<BackendSurface, { kind: "local" }>) => {
  if (surface.name === "storageId") return (prefix?: string) => createStorageId(prefix);
  if (surface.name === "middlewareResult") return middlewareResult(surface.type);
  if (surface.name === "recordDerivedId") {
    const derive = surface.namespace && createStorageMigration(surface.namespace);
    return (n: number | string) => {
      if (!derive) throw new Error("ids.derive requires a run context");
      if (!(typeof n === "string" || (typeof n === "number" && Number.isFinite(n))))
        throw new Error("Invalid derived ID key");
      return derive.id(JSON.stringify(n));
    };
  }
  if (surface.name === "recordPosition") {
    const device = `${surface.deviceId}:${crypto.randomUUID()}`;
    let counter = 0;
    return (before: string | null, after: string | null) => {
      if (before !== null && typeof before !== "string") throw new Error("Invalid order position");
      if (after !== null && typeof after !== "string") throw new Error("Invalid order position");
      const cycle = 62 ** 5;
      const next = ++counter;
      return between(before, after, `${device}:${Math.floor(next / cycle)}`, next % cycle);
    };
  }
  if (surface.name === "position") return createStoragePositions(surface.deviceId).between;
  if (surface.name === "scopedRecordId")
    return () => {
      throw new Error("records.id is only available on storage returned by storage.scope(...).");
    };
  if (surface.name === "fileUrl") {
    const { prefix } = surface;
    return (id: string) => `${prefix}${encodeURIComponent(id)}/content`;
  }
  const { namespace } = surface;
  // Same encoding as pstdio-sync's storageRecordId, which this layer may not import. The process
  // runtime API test compares the result with the host's own records.id.
  return (key: string) => JSON.stringify([...namespace, key]);
};

// Mirrors the host's resolveStorageScopeInput (command-environment/storage.ts) and recordId's "kv" namespace.
export const scopeNamespace = (projectId: string, scope: StorageScope) => {
  if (scope?.type === "project") return ["project", projectId, "kv"];
  if (scope?.type === "resource") {
    if (!scope.resource?.id) throw new Error("resource storage scope requires resource.id");
    return ["resource", scope.resource.id, "kv"];
  }
  if (!scope?.id) throw new Error(`${scope?.type} storage scope requires id`);
  return [scope.type!, scope.id, "kv"];
};
