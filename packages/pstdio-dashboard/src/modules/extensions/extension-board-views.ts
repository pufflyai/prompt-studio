import type { DataTableRendererSettings } from "@pstdio/sdk/extensions";
import { createSharedCollectionViews } from "@/shared/collections/collection-views";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";
import type { WorkbenchExtensionDataTableRendererAdapter } from "../../workbench/extension-host/contributions/data-table-renderer-contributions";
import type { WorkbenchExtensionKanbanRendererAdapter } from "../../workbench/extension-host/contributions/kanban-renderer-adapter";
import type { KanbanRendererSettings } from "../../workbench/model";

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
  const localId = metadata.views.find((view) => view.id === record.id)!.localId;
  return createSharedCollectionViews<TSettings>({
    projectId,
    extensionId: record.extensionId,
    localId,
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
