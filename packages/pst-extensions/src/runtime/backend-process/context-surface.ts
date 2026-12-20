import { storagePositionsDevice } from "pst-api-contracts";
import {
  type ExtensionApiMode,
  extensionContextApi,
  type LegacyExtensionStorageApi,
  type RecordsContextData,
  recordsContextData,
} from "pst-api-contracts/extension-host";
import { isNavigationScoped } from "../runner/host-context";
import { serviceSurfaces } from "./service-surfaces";
import type { BackendSurface } from "./surface";

type Members = Record<string, BackendSurface>;

const object = (members: Members) => ({ kind: "object", members }) satisfies BackendSurface;
const value: BackendSurface = { kind: "value" };
const notify: BackendSurface = { kind: "notify" };
const calls = (...names: string[]) =>
  Object.fromEntries<BackendSurface>(names.map((name) => [name, { kind: "async" }]));
const values = (...names: string[]) => Object.fromEntries<BackendSurface>(names.map((name) => [name, value]));

type StorageData = { namespace?: string[]; deviceId?: string; filePrefix: string; privateVersion?: number };

const blobs = (filePrefix: string) =>
  object({
    ...calls("put", "update", "get", "getBytes", "list", "delete"),
    urlFor: { kind: "local", name: "fileUrl", prefix: filePrefix },
  });

const collection = (filePrefix: string) =>
  object({
    ...calls(
      "read",
      "get",
      "list",
      "put",
      "update",
      "updateIfUnchanged",
      "createIfAbsent",
      "deleteIfValue",
      "create",
      "delete",
    ),
    attachments: { kind: "factory", returns: blobs(filePrefix) },
  });

const records = (namespace?: string[]) =>
  object({
    ...calls(
      "read",
      "readMany",
      "list",
      "query",
      "aggregate",
      "defineIndexes",
      "commit",
      "commitIfCurrent",
      "outcome",
      "conflicts",
      "inspect",
      "resolve",
    ),
    id: namespace ? { kind: "local", name: "recordId", namespace } : { kind: "local", name: "scopedRecordId" },
  });

const log = object({ ...calls("append", "read"), follow: { kind: "iterate", signalArg: 0 } });

const storageMembers = ({
  projectId,
  namespace,
  deviceId,
  filePrefix,
  privateVersion,
}: StorageData & { projectId: string }) =>
  ({
    ...calls("get", "set", "delete", "canMigrate", "readLegacy"),
    ...(privateVersion !== undefined
      ? {
          private: object({
            version: { kind: "constant", value: privateVersion },
            ...calls("read", "write", "delete"),
          }),
        }
      : {}),
    migrate: { kind: "migrate", projectId },
    observe: { kind: "subscribe" },
    text: { kind: "factory", returns: object(calls("edit")) },
    log: { kind: "factory", returns: log, snapshotArguments: true },
    assets: object({
      ...calls("getTransfer", "cancel", "read", "verifyComplete", "collect"),
      stage: { kind: "asset-stage" },
    }),
    ids: object({ create: { kind: "local", name: "storageId" } }),
    ...(deviceId ? { positions: object({ between: { kind: "local", name: "position", deviceId } }) } : {}),
    records: records(namespace),
    files: blobs(filePrefix),
    collection: { kind: "factory", returns: collection(filePrefix) },
  }) satisfies Members;

/** Storage at the project scope; `scope(...)` resolves its record namespace in the worker. */
const storageSurface = (projectId: string, data: Omit<StorageData, "namespace">) => {
  // The host validates the scoped shape; the worker adds the scope's own records.id when it creates one.
  // Both read one snapshot of the selector, taken when the scope is selected.
  const scoped: Extract<BackendSurface, { kind: "object" }> = {
    kind: "object",
    members: storageMembers({ ...data, projectId }),
  };
  const scope = {
    kind: "factory",
    returns: scoped,
    snapshotArguments: true,
    scopeOf: projectId,
  } satisfies BackendSurface;
  scoped.members.scope = scope;
  return object({ ...storageMembers({ ...data, projectId, namespace: ["project", projectId, "kv"] }), scope });
};

type ContextData = {
  projectId: string;
  extensionId?: string;
  navigation?: unknown;
  storage?: unknown;
  [extensionContextApi]?: ExtensionApiMode;
};

const recordsStorageSurface = (storage: unknown, filePrefix: string) => {
  const data = (storage as { records?: Record<symbol, RecordsContextData> } | undefined)?.records?.[recordsContextData];
  if (!data) throw new Error("Records host context is missing its bound identity data");
  return object({
    records: object({
      projectId: value,
      ...calls("get", "getMany", "deletion", "canMigrate", "query", "count", "refs", "commit", "outcome"),
      ids: object({
        create: { kind: "local", name: "storageId" },
        derive: { kind: "local", name: "recordDerivedId", namespace: data.deriveNamespace },
      }),
      positions: object({ between: { kind: "local", name: "recordPosition", deviceId: data.positionDevice } }),
      watch: { kind: "records-watch" },
      readModels: object({
        ...calls("select", "project", "summarize", "validate"),
        prepare: { kind: "record-model-prepare" },
        watch: { kind: "record-model-watch" },
      }),
      migrate: { kind: "records-migrate", namespace: data.namespace },
    }),
    assets: object({ ...calls("getTransfer", "cancel", "read", "verifyComplete"), stage: { kind: "asset-stage" } }),
    files: blobs(filePrefix),
  });
};

// The host still ends a session with the call that opened it; the worker's handle stays readable until dropped.
const terminalSurface = object({
  openSession: {
    kind: "handle",
    members: { id: "id", write: "notify", resize: "notify", kill: "async", events: "iterate" },
    cleanupReserve: "kill",
  },
});

/** Describes only supported services that are present on this invocation's host context. */
export const extensionContextSurface = (context: ContextData) => {
  const { projectId, extensionId, storage } = context;
  const legacyStorage = storage as Partial<Pick<LegacyExtensionStorageApi, "private" | "positions">> | undefined;
  const records = context[extensionContextApi]?.storage === "records";
  const filePrefix = `/v1/projects/${encodeURIComponent(projectId)}/extensions/${encodeURIComponent(extensionId ?? "")}/files/`;
  const services: Members = {
    ...serviceSurfaces,
    logger: object({ info: notify, warn: notify, error: notify }),
    navigation: object({
      open: isNavigationScoped(context.navigation) ? { kind: "notify", check: "navigationTarget" } : notify,
    }),
    stream: object(calls("write")),
    commands: object({
      ...calls("execute", "discover"),
      ...Object.fromEntries(
        (["continue", "patchParams", "replaceParams", "replaceInvocation", "reject"] as const).map((type) => [
          type,
          { kind: "local", name: "middlewareResult", type },
        ]),
      ),
    }),
    events: object(calls("emit")),
    settings: object(calls("all", "get", "set", "delete")),
    state: object(calls("get", "set", "delete")),
    ...calls("localDirectory"),
    terminal: terminalSurface,
    storage: records
      ? recordsStorageSurface(storage, filePrefix)
      : storageSurface(projectId, {
          deviceId: (legacyStorage?.positions as Record<symbol, string> | undefined)?.[storagePositionsDevice],
          privateVersion: legacyStorage?.private?.version,
          filePrefix,
        }),
  };
  if (records)
    services.activity = object(
      calls("capabilities", "query", "get", "publish", "resolve", "attach", "readAttachment", "handoff", "importEntry"),
    );
  if (records && services.sessions?.kind === "object") {
    const members = { ...services.sessions.members };
    delete members.listActivity;
    services.sessions = object({ ...members, actions: object(calls("record", "recent")) });
  }
  return object({
    ...values(
      "projectId",
      "workspaceId",
      "project",
      "extensionId",
      "name",
      "source",
      "commandId",
      "invocationId",
      "run",
      "schedule",
      "invocation",
      "resource",
      "attachment",
      "slot",
      "eventId",
      "deliveryId",
    ),
    signal: { kind: "signal" },
    ...Object.fromEntries(
      Object.entries(services).filter(([name]) => (context as Record<string, unknown>)[name] != null),
    ),
  });
};

export const emptySurface: BackendSurface = { kind: "object", members: {} };
