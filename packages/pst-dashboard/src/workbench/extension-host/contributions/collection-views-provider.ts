import type { SavedViewStorageDeclaration } from "@pstdio/sdk/extensions";
import type { WorkbenchExtensionCommandContext } from "../host/workbench-extension-command";

export const createCollectionViewsProvider = <TRecord extends { views?: SavedViewStorageDeclaration }, TProvider>(
  context: WorkbenchExtensionCommandContext,
  record: TRecord,
  adapter: { createViewsProvider?(record: TRecord): TProvider },
) => {
  // The default host shares views for every collection. Records needs a declared storage kind.
  if (context.metadata?.requiresSavedViewKind && !record.views?.kind) return;
  return adapter.createViewsProvider?.(record);
};
