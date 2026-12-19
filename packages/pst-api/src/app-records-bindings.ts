import type { ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { RouteDeps } from "./features/deps";
import type { PublishedExtensionInput } from "./services/core-records/published-extension-types";
import { coreItemReference } from "./services/records/references";
import type { createAppRecordsServices } from "./services/records/service";

/** Host consumers share the actual project manager and its explicit core-kind services. */
export const createAppRecordsBindings = (
  manager: Pick<ReturnType<typeof createAppRecordsServices>, "records" | "core">,
) =>
  ({
    recordsService: manager.records,
    projectInfoService: manager.core.projectInfo,
    resourceNumberRecords: manager.core.resourceNumbers,
    resourceSeenRecords: manager.core.seen,
    resourceActivityStore: (projectId: string) =>
      manager.core.resourceActivity({
        projectId,
        resourceReference: async (resource: ResourceRef) => {
          if (resource.projectId !== projectId || !resource.extensionId)
            throw new Error("Activity resource belongs to another project or has no owner");
          const item = await manager.core.resourceNumbers.resourceItem({
            projectId,
            extensionId: resource.extensionId,
            kind: resource.type,
            id: resource.id,
          });
          return item && coreItemReference(item.ownerId, item.kind, item.id);
        },
      }),
    publishedExtensionCatalog: (
      projectId: string,
      access: Pick<PublishedExtensionInput, "authorizeWrite" | "readPolicy" | "signal">,
    ) => manager.core.publishedExtensions({ projectId, ...access }),
  }) satisfies Pick<
    RouteDeps,
    | "recordsService"
    | "projectInfoService"
    | "resourceNumberRecords"
    | "resourceSeenRecords"
    | "resourceActivityStore"
    | "publishedExtensionCatalog"
  >;
