import type { ListExtensionAppearanceResponse, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { accountEvents, type ScopedQuery, type ScopedQueryClient, viewDataEvents } from "@pstdio/sdk/extensions";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections, type RuntimeCollections } from "@/lib/sync/collections";
import { cachedQuery } from "./first-paint/cached-query";
import { getRuntimePaintCache } from "./first-paint/runtime-paint-cache";

interface CatalogInput {
  namespace?: string;
  owner?: RuntimeCollections;
  queries?: ScopedQueryClient;
  loadMetadata?(projectId: string): Promise<WorkbenchExtensionMetadata>;
  loadAppearance?(projectId: string): Promise<ListExtensionAppearanceResponse>;
}

const cachedMetadata = new WeakMap<object, ScopedQuery<WorkbenchExtensionMetadata>>();

/** Raw metadata has one authority; registration and localization are derived projections. */
export const getProjectExtensionQueries = (projectId: string | undefined, input: CatalogInput = {}) => {
  const owner = input.owner ?? getRuntimeCollections();
  const client = getRuntimeApiClient(owner).extensions;
  const root = input.queries ?? getDashboardScopedQueries(owner);
  const queries = root.forScope({ projectId, extensionId: "pstdio" });
  const dependsOn = [viewDataEvents.extensionCatalogChanged.id];
  // Host catalogs aggregate every extension; individual file reads keep their own extension scope.
  const dependency = { extensionId: undefined };
  return {
    get metadata() {
      const query = queries.query({
        id: "extensions.metadata",
        params: input.namespace ?? null,
        dependsOn,
        dependency,
        read: (signal) => input.loadMetadata?.(projectId!) ?? client.metadata(projectId!, { signal }),
      });
      if (input.namespace || input.loadMetadata || !projectId) return query;
      let display = cachedMetadata.get(query);
      if (!display) {
        const { accountId, accountOrigin } = root.getScope();
        display = cachedQuery(
          query,
          getRuntimePaintCache(owner),
          projectId,
          JSON.stringify(["metadata", accountId, accountOrigin]),
        );
        cachedMetadata.set(query, display);
      }
      return display;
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
      return queries.query({
        id: "extensions.list",
        dependsOn: [...dependsOn, accountEvents.changed.id],
        dependency,
        read: (signal) => client.listProject(projectId!, { signal }),
      });
    },
    contributions: (instanceId?: string) =>
      queries.query({
        id: "extensions.contributions",
        params: instanceId ?? null,
        dependsOn,
        dependency,
        read: (signal) => client.contributions(projectId!, instanceId!, { signal }),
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
