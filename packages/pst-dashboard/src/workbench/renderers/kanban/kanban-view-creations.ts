import type { KanbanRendererProps } from "@pstdio/ui/kanban-renderer";
import type { BoardCreationIntent } from "../../extension-host/host/workbench-create-operation";
import type { KanbanRendererRow, RegisteredKanbanRendererContribution } from "../../model";
import type { OperationPreview } from "../../model/registries/mutations/operation-types";
import type { KanbanRendererCreateRequest } from "../../model/registries/renderers/kanban-renderer-registry";
export const boardCreations = (
  pending: readonly OperationPreview[],
  rows: KanbanRendererRow[],
  projectId: string | undefined,
  readKey: string,
) =>
  pending.flatMap((entry) => {
    if (entry.domain !== "resource.create" || !entry.intent || entry.projectId !== projectId) return [];
    const intent = entry.intent as BoardCreationIntent;
    if (intent.openCreatedRow && entry.status !== "unknown") return [];
    if (intent.viewKey !== readKey || rows.some(({ id }) => id === intent.confirmedId)) return [];
    return [{ key: entry.id, columnId: intent.columnId, title: intent.title, unconfirmed: entry.status === "unknown" }];
  });

export const createRowWithRefreshHold = (
  createRow: RegisteredKanbanRendererContribution["onCreateRow"],
  holdRefresh: () => (() => void) | undefined,
  context: Pick<KanbanRendererCreateRequest, "originatingRead"> & {
    canOpenCreatedRow(): KanbanRendererCreateRequest["canOpenCreatedRow"];
  },
): KanbanRendererProps["onCreateRow"] => {
  if (!createRow) return undefined;
  return async (submission) => {
    const release = submission.openCreatedRow === false ? undefined : holdRefresh();
    const viewerCurrent = context.canOpenCreatedRow();
    try {
      await createRow({
        ...submission,
        originatingRead: context.originatingRead,
        canOpenCreatedRow: () => submission.canOpenCreatedRow?.() !== false && viewerCurrent?.() !== false,
      });
    } finally {
      release?.();
    }
  };
};
