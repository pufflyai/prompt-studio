import type { DataTableRendererSettings } from "@pstdio/sdk/extensions";
import { createSharedCollectionViews } from "@/shared/collections/collection-views";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";
import type {
  WorkbenchExtensionDataTableRendererAdapter,
  WorkbenchExtensionKanbanRendererAdapter,
} from "@/workbench/public/extensions";
import type { KanbanRendererSettings } from "@/workbench/public/index";

type BoardRecord = Parameters<NonNullable<WorkbenchExtensionKanbanRendererAdapter["createViewsProvider"]>>[0];
type TableRecord = Parameters<NonNullable<WorkbenchExtensionDataTableRendererAdapter["createViewsProvider"]>>[0];

interface SharedViewsInput {
  projectId: string;
  record: {
    id: string;
    extensionId: string;
    refreshEventIds?: string[];
    schemaRefreshEventIds?: string[];
  };
  metadata: ResolvedWorkbenchExtensionMetadata;
}
const createSharedViews = <TSettings extends NonNullable<import("@pstdio/sdk/api").BoardView["settings"]>>(
  input: SharedViewsInput,
) => {
  const { projectId, record, metadata } = input;
  const { localId, body } = metadata.views.find((view) => view.id === record.id)!;
  const presentation = body.kind === "dataTable" || body.kind === "resourceList" ? body.kind : "kanban";
  return createSharedCollectionViews<TSettings>({
    projectId,
    extensionId: record.extensionId,
    localId,
    presentation,
    record,
  });
};

export const createSharedBoardViews = (
  projectId: string,
  record: BoardRecord,
  metadata: ResolvedWorkbenchExtensionMetadata,
) =>
  createSharedViews<KanbanRendererSettings>({
    projectId,
    record,
    metadata,
  });

export const createSharedTableViews = (
  projectId: string,
  record: TableRecord,
  metadata: ResolvedWorkbenchExtensionMetadata,
) =>
  createSharedViews<DataTableRendererSettings>({
    projectId,
    record,
    metadata,
  });
