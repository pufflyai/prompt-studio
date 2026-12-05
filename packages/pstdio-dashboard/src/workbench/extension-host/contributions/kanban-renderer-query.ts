import type { KanbanRendererRow as WireRow } from "@pstdio/sdk/extensions";
import type { WorkbenchExtensionKanbanRendererRecord } from "pstdio-api-contracts";
import type { KanbanRendererQueryState, ResourceRef } from "../../model";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";
import type { WorkbenchExtensionCommandContext } from "../host/workbench-extension-command";
import {
  executeKanbanRendererCommand,
  isQueryResult,
  type KanbanRendererRow,
  type QueryResult,
  toWorkbenchRow,
} from "./kanban-renderer-contribution-helpers";

export const createKanbanRendererQuery = (input: {
  context: WorkbenchExtensionCommandContext;
  record: WorkbenchExtensionKanbanRendererRecord;
  rowResource: (row: KanbanRendererRow) => ResourceRef | undefined;
  onMetadata: (result: QueryResult) => void;
  /** The placement's resource. Without one, the query follows Main's resource. */
  resource?: ResourceRef;
}) => {
  const { context, record, rowResource, onMetadata, resource } = input;
  const originalRows = new WeakMap<KanbanRendererRow, KanbanRendererRow>();
  let latestQueryId = 0;
  let rowCache = new Map<string, { signature: string; row: KanbanRendererRow }>();
  return {
    original: (row: KanbanRendererRow) => originalRows.get(row) ?? row,
    read: async (state: KanbanRendererQueryState, signal: AbortSignal) => {
      const metadataOnly = state.page?.limit === 0;
      const queryId = metadataOnly ? undefined : ++latestQueryId;
      const value = await executeKanbanRendererCommand(
        context,
        record,
        record.queryHandlerId,
        {
          settings: state.settings,
          filter: state.filter,
          sorts: state.sorts,
          ...(state.page && { page: state.page }),
        },
        state.resource ?? resource,
        { signal, pageParams: state.pageParams },
      );
      const result = isQueryResult(value) ? value : undefined;
      if (metadataOnly) return { rows: [], page: result?.page };
      const wireRows = Array.isArray(value) ? value : (result?.rows ?? []);
      const nextCache = new Map<string, { signature: string; row: KanbanRendererRow }>();
      const mapRow = (row: unknown): KanbanRendererRow => {
        const candidate = row as KanbanRendererRow;
        const signature = JSON.stringify(row);
        const cached = rowCache.get(candidate.id);
        const target = (row as WireRow).target;
        const mapped =
          cached?.signature === signature
            ? cached.row
            : {
                ...toWorkbenchRow(row, rowResource),
                // Resource list children nest to any depth; each level needs mapped targets.
                ...(candidate.children ? { children: candidate.children.map(mapRow) } : {}),
                ...(target
                  ? {
                      target: toWorkbenchNavigationTarget(target, {
                        extensionId: record.extensionId,
                        projectId: context.projectId,
                      }),
                    }
                  : {}),
              };
        originalRows.set(mapped, candidate);
        nextCache.set(mapped.id, { signature, row: mapped });
        return mapped;
      };
      const rows = wireRows.map(mapRow);
      if (queryId === latestQueryId) {
        rowCache = nextCache;
        if (result) onMetadata(result);
      }
      return {
        rows,
        page: result?.page,
        metadata: result && { attributes: result.attributes, boardColumnConfigs: result.boardColumnConfigs },
      };
    },
  };
};
