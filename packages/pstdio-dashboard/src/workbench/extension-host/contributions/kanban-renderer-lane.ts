import type { KanbanLaneDisclosure, KanbanLaneQuery } from "@pstdio/sdk/extensions";
import {
  kanbanLaneDetailsSchema,
  kanbanLaneDisclosureSchema,
  kanbanLanePageMatchesQuery,
  kanbanLanePageSchema,
  kanbanLaneQuerySchema,
  type WorkbenchExtensionKanbanRendererRecord,
} from "pstdio-api-contracts";
import type { ResourceRef } from "../../model";
import type { WorkbenchExtensionCommandContext } from "../host/workbench-extension-command";
import { executeKanbanRendererCommand } from "./kanban-renderer-contribution-helpers";

export const createBoardLane = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionKanbanRendererRecord,
  resource?: ResourceRef,
) => {
  const lane = record.kind !== "resourceList" && record.lane?.viewId === record.id ? record.lane : undefined;
  const scope = { projectId: context.projectId, viewId: record.id };
  return (
    lane && {
      extensionId: lane.extensionId,
      columnGrouping: lane.columnGrouping,
      query: async (input: Omit<KanbanLaneQuery, "projectId" | "viewId">, signal: AbortSignal) => {
        const params = kanbanLaneQuerySchema.parse({ ...input, ...scope });
        const page = kanbanLanePageSchema.parse(
          await executeKanbanRendererCommand(context, record, lane.queryHandlerId, params, resource, {
            signal,
            requireReadOnly: true,
          }),
        );
        if (!kanbanLanePageMatchesQuery(page, params)) throw new Error("Lane returned rows outside the requested page");
        return page;
      },
      disclose: lane.disclosureHandlerId
        ? async (input: Omit<KanbanLaneDisclosure, "projectId" | "viewId">, signal: AbortSignal) => {
            const params = kanbanLaneDisclosureSchema.parse({ ...input, ...scope });
            return kanbanLaneDetailsSchema.parse(
              await executeKanbanRendererCommand(context, record, lane.disclosureHandlerId!, params, resource, {
                signal,
                requireReadOnly: true,
              }),
            );
          }
        : undefined,
    }
  );
};
