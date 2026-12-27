import type {
  CommandContext,
  ExtensionActivityApi,
  ExtensionContextBase,
  ExtensionDefinition,
  ExtensionSessionsApi,
  JsonObject,
  JsonValue,
  RendererContext,
  ResourceRef,
  Struct,
  WorkspaceTypeProvider,
} from "./extension-kernel";
import { EXTENSION_API_VERSION } from "./extension-kernel/types/extension.ts";
import type { ExtensionResourcesApi as LegacyResourcesApi } from "./extension-kernel/types/resources";
import type { ExtensionStorageApi as LegacyStorageApi } from "./extension-kernel/types/storage";
import type { StorageLogDefinition } from "./extension-kernel/types/storage-logs";
import type { StorageRecordIndex } from "./extension-kernel/types/storage-records";

export type { ExtensionResourcesApi as LegacyExtensionResourcesApi } from "./extension-kernel/types/resources";
export type {
  ExtensionStorageApi as LegacyExtensionStorageApi,
  ExtensionStorageCollectionApi,
  ExtensionStorageMigration,
  ExtensionStoragePositionsApi,
  ExtensionStorageTextApi,
  StorageScope,
} from "./extension-kernel/types/storage";
export type {
  ExtensionLogApi,
  ExtensionLogOptions,
  StorageLogDefinition,
  StorageLogEntry,
  StorageLogPage,
  StorageLogRead,
  StorageTextDeclaration,
} from "./extension-kernel/types/storage-logs";
export type * from "./extension-kernel/types/storage-records";

/** Chosen once by the app database provider. It is not an extension-declared capability. */
export const legacyExtensionApi = Object.freeze({ storage: "legacy", apiVersion: EXTENSION_API_VERSION } as const);
export const recordsExtensionApi = Object.freeze({ storage: "records", apiVersion: EXTENSION_API_VERSION } as const);
export type ExtensionApiMode = typeof legacyExtensionApi | typeof recordsExtensionApi;

// The public API version does not identify a database provider. Never share a
// prepared context or an accepted source across the private storage boundary.
export const extensionApiIdentity = (mode: ExtensionApiMode) => `${mode.storage}:${mode.apiVersion}`;
export const sameExtensionApi = (left: ExtensionApiMode | undefined, right: ExtensionApiMode) =>
  left?.storage === right.storage && left.apiVersion === right.apiVersion;

export const extensionContextApi = Symbol.for("pstdio.extensionContext.api");
export const recordsContextData = Symbol.for("pstdio.records.contextData");
export interface RecordsContextData {
  namespace: string[];
  deriveNamespace?: string[];
  positionDevice: string;
}

export interface LegacyExtensionActivityApi extends ExtensionActivityApi {
  record(input: {
    message: string;
    target?: ResourceRef;
    related?: ResourceRef[];
    metadata?: JsonObject;
  }): Promise<{ id: string }>;
}

export interface LegacyExtensionContextBase<TSettings extends Record<string, unknown> = Record<string, unknown>>
  extends Omit<ExtensionContextBase<TSettings>, "storage" | "resources" | "activity" | "sessions"> {
  storage: LegacyStorageApi;
  resources: LegacyResourcesApi;
  activity: LegacyExtensionActivityApi;
  sessions: LegacyExtensionSessionsApi;
}

export interface LegacyExtensionSessionsApi extends ExtensionSessionsApi {
  listActivity(
    sessionId: string,
    input?: import("./sessions").ListSessionActivityInput,
  ): Promise<import("./activity").ActivityPage>;
}

export type LegacyCommandContext<
  TSettings extends Record<string, unknown> = Record<string, unknown>,
  TChunk extends JsonValue = JsonValue,
> = LegacyExtensionContextBase<TSettings> & Omit<CommandContext<TSettings, TChunk>, keyof ExtensionContextBase>;

export interface LegacyExtensionStorageDeclaration {
  records?: { text?: readonly { prefix: string; fields: readonly string[] }[] };
  logs?: readonly (string | StorageLogDefinition)[];
}

/** Loader-owned definitions retain the admitted storage version; no public mixed context exists. */
type Command = NonNullable<ExtensionDefinition["commands"]>[number];
type Hook = NonNullable<ExtensionDefinition["hooks"]>[number];
type Middleware = NonNullable<ExtensionDefinition["middlewares"]>[number];
type HostCommand = Omit<Command, "run"> & {
  run: HostExtensionHandler<HostCommandContext, Parameters<Command["run"]>[1], Awaited<ReturnType<Command["run"]>>>;
};
type HostHook = Omit<Hook, "run"> & {
  run: HostExtensionHandler<HostEventContext, Parameters<Hook["run"]>[1], Awaited<ReturnType<Hook["run"]>>>;
};
type HostMiddleware = Omit<Middleware, "run"> & {
  run: HostExtensionHandler<
    HostCommandContext,
    Parameters<Middleware["run"]>[1],
    Awaited<ReturnType<Middleware["run"]>>
  >;
};
type ContextMember<T, Context> = T extends (context: ExtensionContextBase, ...args: infer Args) => infer Result
  ? { invoke(context: Context, ...args: Args): Result }["invoke"]
  : T;
export type HostWorkspaceTypeProvider = {
  [K in keyof WorkspaceTypeProvider]: ContextMember<WorkspaceTypeProvider[K], HostExtensionContext>;
};
export type LegacyWorkspaceTypeProvider = {
  [K in keyof WorkspaceTypeProvider]: ContextMember<WorkspaceTypeProvider[K], LegacyExtensionContextBase>;
};
export type HostExtensionDefinition = Omit<
  ExtensionDefinition,
  "storage" | "commands" | "hooks" | "middlewares" | "workspaceTypes"
> & {
  storage?: ExtensionDefinition["storage"] | LegacyExtensionStorageDeclaration;
  storageIndexes?: StorageRecordIndex[];
  commands?: readonly HostCommand[];
  hooks?: readonly HostHook[];
  middlewares?: readonly HostMiddleware[];
  workspaceTypes?: readonly HostWorkspaceTypeProvider[];
};

export type HostExtensionContext = ExtensionContextBase | LegacyExtensionContextBase;
export type HostCommandContext = CommandContext | LegacyCommandContext;
export type HostEventContext = HostExtensionContext & { eventId: string; deliveryId: string };

/** Host dispatch happens only after the provider and admitted source version agree. */
export type HostExtensionHandler<TContext, TParams = Struct, TResult = unknown> = {
  invoke(context: TContext, params: TParams): TResult | Promise<TResult>;
}["invoke"];

/** Host-only authoring types for the isolated released runtime and its behavior tests. */
export type LegacyExtensionDefinition = Omit<
  HostExtensionDefinition,
  "storage" | "commands" | "hooks" | "middlewares" | "workspaceTypes"
> & {
  storage?: LegacyExtensionStorageDeclaration;
  commands?: readonly (Omit<Command, "run"> & {
    run: HostExtensionHandler<LegacyCommandContext, Parameters<Command["run"]>[1], Awaited<ReturnType<Command["run"]>>>;
  })[];
  hooks?: readonly (Omit<Hook, "run"> & {
    run: HostExtensionHandler<
      LegacyExtensionContextBase & { eventId: string; deliveryId: string },
      Parameters<Hook["run"]>[1],
      Awaited<ReturnType<Hook["run"]>>
    >;
  })[];
  middlewares?: readonly (Omit<Middleware, "run"> & {
    run: HostExtensionHandler<
      LegacyCommandContext,
      Parameters<Middleware["run"]>[1],
      Awaited<ReturnType<Middleware["run"]>>
    >;
  })[];
  workspaceTypes?: readonly LegacyWorkspaceTypeProvider[];
};
export type LegacyRendererCallback<
  TInput extends Struct = Struct,
  TResult = unknown,
  TSettings extends Record<string, unknown> = Record<string, unknown>,
> = (
  context: LegacyExtensionContextBase<TSettings>,
  input: TInput & { renderer: RendererContext },
) => TResult | Promise<TResult>;

export const isLegacyExtensionContext = (context: unknown): context is LegacyExtensionContextBase =>
  !!context &&
  typeof context === "object" &&
  (context as { [extensionContextApi]?: ExtensionApiMode })[extensionContextApi]?.storage === "legacy";
