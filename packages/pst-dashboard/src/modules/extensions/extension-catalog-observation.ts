import { catalogChangeScopes } from "@/lib/extension-catalog-events";
import { getDashboardQueryClient } from "@/lib/query-client";
import { type CollectionChange, type getRuntimeCollections, subscribeCollections } from "@/lib/sync/collections";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import {
  projectCompositionChangedEventId,
  subscribeToExtensionEventFeed,
} from "@/shared/extensions/extension-webview-broadcast";
import {
  invalidateExtensionAuxiliaryQueries,
  invalidateExtensionQueries,
} from "@/shared/extensions/project-extension-cache";
import type { WorkbenchModuleContext } from "@/workbench/public/index";

export const observeProjectComposition = (
  projectId: () => string | undefined,
  owner: ReturnType<typeof getRuntimeCollections>,
  refresh: { refresh(projectId: string): void },
) =>
  subscribeToExtensionEventFeed((event) => {
    const id = projectId();
    if (event.id !== projectCompositionChangedEventId || !id || (event.projectId && event.projectId !== id)) return;
    void invalidateExtensionQueries(getDashboardQueryClient(owner), id);
    refresh.refresh(id);
  }, owner);

const extensionSyncTables = new Set<CollectionChange["table"]>(["installed_extension_sources", "extension_instances"]);
export const observeCatalogInvalidations = (
  projectId: () => string | undefined,
  owner: ReturnType<typeof getRuntimeCollections>,
) =>
  subscribeCollections((change) => {
    if (!change || !extensionSyncTables.has(change.table)) return;
    const id = projectId();
    const scopes = catalogChangeScopes(change);
    if (!scopes.has(undefined) && !scopes.has(id)) return;
    void invalidateExtensionAuxiliaryQueries(getDashboardQueryClient(owner), id);
  });

interface CatalogObservation {
  clear(): void;
  resume(projectId: string): void;
}
export const observeCatalogActivation = (
  ctx: WorkbenchModuleContext,
  projectId: () => string | undefined,
  metadataRefresh: CatalogObservation & { refresh(id: string): void },
  appearanceRefresh: CatalogObservation,
) => {
  registerToolsRetry(ctx, metadataRefresh.refresh);
  return ctx.activation.store.subscribe((next, previous) => {
    if (next.active === previous.active) return;
    if (!next.active) {
      metadataRefresh.clear();
      appearanceRefresh.clear();
    } else if (projectId()) {
      appearanceRefresh.resume(projectId()!);
      metadataRefresh.resume(projectId()!);
    }
  });
};

const registerToolsRetry = (ctx: WorkbenchModuleContext, refresh: (id: string) => void) => {
  ctx.commands.registerCommand(
    { id: dashboardCommandIds.retryProjectTools, label: "Retry loading project tools" },
    {
      execute: () => {
        const projectId = getDashboardSelectedProjectId(ctx);
        if (projectId) refresh(projectId);
      },
    },
  );
};
