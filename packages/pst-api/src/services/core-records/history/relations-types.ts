import type { ResourceAnchor } from "pstdio-api-contracts/extension-kernel";
import type { createSqliteCoreServices, HistorySourceOwner } from "pstdio-db/sqlite";
import type { RecordState } from "pstdio-records";
import type { SpaceHandle } from "../../records/service";
import type { RecordsOwner, RecordsService } from "../../records/types";
import type { LocalKind, LocalResource } from "../links-types";
import type { PrivateRecordOwner } from "../preferences-store";
import type { createProjectLinkAdmission } from "../project-link-admission";

export interface HistoryLinkSource {
  projectId: string;
  kind: LocalKind;
  entityId: string;
  deviceId: string;
}
export interface HistoryRelationInput {
  records: RecordsService;
  local: Pick<ReturnType<typeof createSqliteCoreServices>, "history" | "sessions" | "workspaces" | "projects">;
  deviceId: string;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  exists(owner: RecordsOwner): boolean;
  admission: ReturnType<typeof createProjectLinkAdmission>;
  privateOwner?: () => Promise<PrivateRecordOwner | undefined>;
}
export interface HistoryLinkBinding {
  source: HistoryLinkSource;
  owner: RecordsOwner;
  handle: SpaceHandle;
  row?: RecordState;
}
export interface HistoryLinkReader {
  readHistoryAnchors(
    source: HistoryLinkSource & { owner: HistorySourceOwner },
    options?: { includeIncoming?: boolean; signal?: AbortSignal },
  ): Promise<ResourceAnchor[]>;
}
export const localHistorySource = (deviceId: string, resource: LocalResource): HistoryLinkSource => {
  if (
    resource.extensionId !== "pstdio" ||
    (resource.type !== "session" && resource.type !== "workspace") ||
    !resource.projectId ||
    !resource.id
  )
    throw new Error("History relations require a local session or workspace");
  return { kind: resource.type, entityId: resource.id, projectId: resource.projectId, deviceId };
};
