import type { ExtensionAssetsApi, RecordKindDeclarations, Records } from "pstdio-api-contracts/extension-kernel";
import type { createSqliteCoreServices, LocalResourceLinks } from "pstdio-db/sqlite";
import type { EventBus } from "../../features/sync/event-bus";

export type RecordsSpace = { type: "project" } | { type: "private"; userId: string };

export interface RecordsOwner {
  projectId: string;
  ownerId: string;
  space?: RecordsSpace;
  runId?: string;
  signal?: AbortSignal;
}

export interface RecordsService {
  registerKinds(input: RecordsOwner & { kinds: RecordKindDeclarations }): Promise<void>;
  forOwner(input: RecordsOwner): Records;
  /** Immutable file bytes are staged/uploaded before their references enter a commit. */
  forAssets(input: RecordsOwner): ExtensionAssetsApi;
  projectCreated(projectId: string): Promise<void>;
  projectDeleted(projectId: string): Promise<void>;
  closeProject(projectId: string): Promise<void>;
  close(): Promise<void>;
}

export type LocalRecordServices = Pick<
  ReturnType<typeof createSqliteCoreServices>,
  "projects" | "files" | "preferences" | "meta"
>;

export interface AppRecordsInput {
  home: string;
  storageRoot: string;
  deviceId: string;
  local: LocalRecordServices;
  eventBus?: EventBus;
}

export type RecordsLocalLinks = LocalResourceLinks;
