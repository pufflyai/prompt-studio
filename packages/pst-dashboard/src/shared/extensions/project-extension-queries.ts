import type { ListExtensionAppearanceResponse, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { accountEvents, type ScopedQueryClient, viewDataEvents } from "@pstdio/sdk/extensions";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections, type RuntimeCollections } from "@/lib/sync/collections";

interface CatalogInput {
  namespace?: string;
  owner?: RuntimeCollections;
  queries?: ScopedQueryClient;
  loadMetadata?(projectId: string): Promise<WorkbenchExtensionMetadata>;
  loadAppearance?(projectId: string): Promise<ListExtensionAppearanceResponse>;
}

/** Raw metadata has one authority; registration and localization are derived projections. */
export const getProjectExtensionQueries = (projectId: string | undefined, input: CatalogInput = {}) => {
  const owner = input.owner ?? getRuntimeCollections();
  const client = getRuntimeApiClient(owner).extensions;
  const root = input.queries ?? getDashboardScopedQueries(owner);
  const queries = root.forScope({ projectId, extensionId: "pstdio" });
  const dependsOn = [viewDataEvents.extensionCatalogChanged.id];
  // Host catalogs aggregate every extension; individual file reads keep their own extension scope.
  const dependency = { extensionId: undefined };
  const inventory = (installedOnly: boolean) =>
    queries.query({
      id: "extensions.list",
      params: installedOnly ? "installed" : undefined,
      dependsOn: [...dependsOn, accountEvents.changed.id],
      dependency,
      read: (signal) => client.listProject(projectId!, { signal, registryOrigins: true, installedOnly }),
    });
  return {
    get metadata() {
      return queries.query({
        id: "extensions.metadata",
        params: input.namespace ?? null,
        dependsOn,
        dependency,
        read: (signal) => input.loadMetadata?.(projectId!) ?? client.metadata(projectId!, { signal }),
      });
    },
    get appearance() {
      return queries.query({
        id: "extensions.appearance",
        params: input.namespace ?? null,
        dependsOn,
        dependency,
        read: (signal) => input.loadAppearance?.(projectId!) ?? client.listAppearance(projectId!, { signal }),
      });
    },
    get extensions() {
      return inventory(false);
    },
    get installed() {
      return inventory(true);
    },
    contributions: (instanceId?: string) =>
      queries.query({
        id: "extensions.contributions",
        params: instanceId ?? null,
        dependsOn,
        dependency,
        read: (signal) => client.contributions(projectId!, instanceId!, { signal }),
      }),
    // The version keys the read, so an upgrade or reload never shows the previous release's date.
    release: (instanceId?: string, version?: string | null) =>
      queries.query({
        id: "extensions.release",
        params: [instanceId ?? null, version ?? null],
        dependsOn,
        dependency,
        read: (signal) => client.release(projectId!, instanceId!, { signal }),
      }),
    marketplace: (installName?: string) =>
      queries.query({
        id: "extensions.marketplace",
        params: installName ?? null,
        dependsOn,
        dependency,
        read: (signal) => client.marketplaceContributions(projectId!, installName!, { signal }),
      }),
    settings: (instanceId?: string) =>
      queries.query({
        id: "extensions.settings",
        params: instanceId ?? null,
        dependsOn,
        dependency,
        read: (signal) => client.projectSettings.all(projectId!, instanceId!, { signal }),
      }),
  };
};
