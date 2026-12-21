import type {
  ExtensionAssetsApi,
  RecordKindDeclarations,
  RecordReadModels,
  Records,
} from "pst-api-contracts/extension-kernel";
import type { createSqliteCoreServices, LocalResourceLinks } from "pst-db/sqlite";
import type { ChangeEvent, NativeFieldBinding, StoreOptions } from "pstdio-records";
import type { RelayTransportOptions } from "pstdio-records-sync";
import type { EventBus } from "../../features/sync/event-bus";
import type { PrivateRecordOwner } from "../core-records/preferences-store";
import type { createProjectWork } from "../project-work";
import type { RecordAssetTransfers } from "../record-storage/asset-types";
import type { RecordReadModelManagerInput } from "./read-model-types";
import type { createRecordReadModelManager } from "./read-models";

/** Local unclaimed history is host-internal and never attaches to a relay. */
export type RecordsSpace = { type: "project" } | { type: "private"; userId: string } | { type: "local-unclaimed" };

export interface RecordsOwner {
  projectId: string;
  ownerId: string;
  space?: RecordsSpace;
  runId?: string;
  signal?: AbortSignal;
  /** Host-only anchor-validator boundary, including direct item ref writes. */
  linksReadOnly?: boolean;
}

export interface RecordsService {
  connectSpace(input: RecordsConnectInput): Promise<RecordsSpaceConnection>;
  /** Host admission for one project's core operations; no transaction spans different files. */
  withProjectAdmission<T>(projectId: string, key: string, run: () => Promise<T>): Promise<T>;
  /** Trusted host lookup over the same space's maintained reference index. */
  referencePage(query: HostRecordReferences): Promise<{
    rows: { src: string; role: string; dst: string }[];
    next: string | null;
  }>;
  nativeField(
    owner: RecordsOwner,
    id: string,
    path: string,
  ): Promise<{ binding: NativeFieldBinding; content: string; revision: string } | undefined>;
  ensureDocumentKind(owner: RecordsOwner): Promise<void>;
  registerKinds(input: RecordsOwner & { kinds: RecordKindDeclarations }): Promise<void>;
  /** Existing admitted schema only; no Records-space opening or value hydration. */
  kindSignature(input: RecordsOwner, expected?: RecordKindDeclarations): string | undefined;
  registeredKinds(input: RecordsOwner): Promise<Array<{ kind: string; indexes: readonly (readonly string[])[] }>>;
  projectKinds(
    projectId: string,
  ): Promise<Array<{ ownerId: string; kind: string; indexes: readonly (readonly string[])[] }>>;
  subscribeProjectChanges(listener: (event: ProjectRecordsChange) => void): () => void;
  /** Host-only metadata, including private spaces; never part of the project observer. */
  subscribeSpaceChanges(
    projectId: string,
    listener: (event: SpaceRecordsChange, ids: readonly string[]) => void,
  ): () => void;
  /** Extension publication checks run inside the owner budget, before any commit work. */
  forOwner(input: RecordsOwner, authorizeCommit?: () => Promise<void>): Records;
  forReadModels(input: RecordsOwner): RecordReadModels;
  prepareDeclaredReadModel: ReturnType<typeof createRecordReadModelManager>["prepareDeclared"];
  assertPreparedReadModel: ReturnType<typeof createRecordReadModelManager>["assertPrepared"];
  beginReadModelInstallation: ReturnType<typeof createRecordReadModelManager>["beginInstallation"];
  reconcileReadModels: ReturnType<typeof createRecordReadModelManager>["reconcileAdmitted"];
  /** Immutable file bytes are staged/uploaded before their references enter a commit. */
  forAssets(input: RecordsOwner): ExtensionAssetsApi;
  forAssetTransfers(input: RecordsOwner): RecordAssetTransfers;
  projectCreated(projectId: string): Promise<void>;
  projectDeleted(projectId: string): Promise<void>;
  closeProject(projectId: string): Promise<void>;
  close(): Promise<void>;
}

export interface RecordsConnectInput extends Omit<RelayTransportOptions, "space" | "assets"> {
  projectId: string;
  space?: RecordsSpace;
  syncSpace: RelayTransportOptions["space"];
  /** Per-space host notifications; private kinds never enter the shared project observer. */
  onChange?: (event: ChangeEvent) => void;
}
export interface RecordsSpaceConnection {
  continueFromThisDevice(id: string): Promise<void>;
  synchronize(): Promise<void>;
  buildLatestState(): Promise<boolean>;
  status(): {
    firstDownloaded: boolean;
    downloaded: boolean;
    pending: boolean;
    pendingItems: number;
    needsAttention: boolean;
    continuationId?: string;
    connected: boolean;
    busy: boolean;
  };
  disconnect(): Promise<void>;
  done: Promise<void>;
}

export interface HostRecordReferences {
  owner: RecordsOwner;
  /** Complete address, e.g. canonical-owner:plain-id or sha256:digest. */
  target: string;
  dir: "in" | "out";
  role?: string;
  source?: { ownerId: string; kind?: string };
  limit: number;
  after?: string;
}

export interface ProjectRecordsChange {
  projectId: string;
  kinds: string[];
  origin: "local" | "remote" | "reset";
}

export interface SpaceRecordsChange extends ProjectRecordsChange {
  space: RecordsSpace;
}

export type LocalRecordServices = Pick<
  ReturnType<typeof createSqliteCoreServices>,
  "projects" | "files" | "preferences" | "meta" | "history" | "sessions" | "workspaces"
>;

export interface AppRecordsInput {
  projectWork?: Pick<ReturnType<typeof createProjectWork>, "run" | "assertRecordAccess">;
  upgradeJournal?: StoreOptions["upgradeJournal"];
  readModels?: Pick<RecordReadModelManagerInput, "declarations" | "inputs">;
  home: string;
  storageRoot: string;
  deviceId: string;
  local: LocalRecordServices;
  eventBus?: EventBus;
  /** Active origin+account lease; omitted while logged out. Entity claims remain journal-owned. */
  privateOwner?: () => Promise<PrivateRecordOwner | undefined>;
}

export type RecordsLocalLinks = LocalResourceLinks;
