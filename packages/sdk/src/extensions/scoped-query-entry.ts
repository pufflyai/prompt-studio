import type { QueryClient, QueryKey } from "@tanstack/query-core";

/**
 * Find a scoped query's own cache entry by its hash.
 *
 * An exact-key filter makes TanStack hash the filter key again for every cached query.
 * Views invalidate their owners on every resource change, so that cost grew with the
 * cache and froze the workbench for seconds after long uptime.
 */
export const createQueryEntry = (client: QueryClient, queryKey: QueryKey) => {
  const { queryHash } = client.defaultQueryOptions({ queryKey });
  return () => client.getQueryCache().get(queryHash);
};

export type QueryEntry = ReturnType<typeof createQueryEntry>;
