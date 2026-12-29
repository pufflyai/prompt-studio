import type { CloudProjectCatalog, DeviceLogin, ProjectCopyAccount } from "@pstdio/sdk/client";
import { accountEvents } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { readNativeCloudProjectCatalog } from "pst-api-contracts";
import { useEffect } from "react";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections, type RuntimeCollections } from "@/lib/sync/collections";
import { subscribeToExtensionEventFeed } from "@/shared/extensions/extension-webview-broadcast";
import { projectTeamAccountId } from "./project-copy-scope";

export const cloudProjectCatalogKey = ["cloud-project-catalog"] as const;

export const cloudCatalogKeyFor = (
  managerOrigin?: string,
  accountId?: string,
  deviceId?: string,
  projectAccountId = accountId,
) => [...cloudProjectCatalogKey, managerOrigin, accountId, deviceId, projectAccountId] as const;

export const cloudProjectDeletionKey = (id: string, account?: ProjectCopyAccount, login?: DeviceLogin) =>
  ["project-cloud-deletion", login?.managerOrigin, login?.accountId, login?.deviceId, account?.accountId, id] as const;

const catalogOptions = (
  runtime: RuntimeCollections,
  login?: DeviceLogin | null,
  accountId?: string,
  available = true,
) => {
  const scopeAccountId = accountId ?? login?.accountId;
  return {
    queryKey: cloudCatalogKeyFor(login?.managerOrigin, login?.accountId, login?.deviceId, scopeAccountId),
    enabled: available,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      if (!available) throw new Error("The active Cloud account changed");
      const catalog = await getRuntimeApiClient(runtime).account.projectsCatalog({
        signal,
        accountId,
        expectedDevice: login ?? undefined,
      });
      if (catalog.account?.accountId !== scopeAccountId || catalog.account?.managerOrigin !== login?.managerOrigin)
        throw new Error("The active Cloud account changed");
      return readNativeCloudProjectCatalog(catalog);
    },
    retry: false,
    refetchInterval: ({ state }: { state: { data?: CloudProjectCatalog } }) =>
      state.data?.deletions.length ||
      state.data?.projects.some(({ presence }) => presence === "downloading" || presence === "removing")
        ? 1500
        : (false as const),
  };
};

/** The Cloud projects of several teams. `useCloudProjectCatalog` keeps them current. */
export const useTeamProjectCatalogs = (login: DeviceLogin | undefined | null, teamIds: string[]) => {
  const runtime = getRuntimeCollections();
  return useQueries({
    queries: teamIds.map((teamId) => catalogOptions(runtime, login, teamId)),
    combine: (results) =>
      results.flatMap(({ data }, index) => (data ? [{ teamId: teamIds[index]!, catalog: data }] : [])),
  });
};

export const useCloudProjectCatalog = (
  selectedAccountId?: string,
  forProjectId?: string,
  options?: { includeLocalProject?: boolean },
) => {
  const runtime = getRuntimeCollections();
  const accountStatus = getDashboardAccountStatusQuery(runtime);
  const { data: status, fetching } = useScopedQuery(accountStatus);
  const login = status?.login;
  const queryClient = useQueryClient();
  const signedIn = Boolean(login && !status?.signInRequired);
  const projectAccountId = forProjectId ? projectTeamAccountId(status, forProjectId) : undefined;
  const accountId = selectedAccountId ?? projectAccountId;
  const scopeAccountId = accountId ?? login?.accountId;
  const localLookup = Boolean(
    options?.includeLocalProject && forProjectId && !accountId && !login && status?.signInRequired,
  );
  const cloudLookup =
    signedIn &&
    (!forProjectId || !selectedAccountId || selectedAccountId === projectAccountId) &&
    (!accountId || Boolean(status?.teamAccounts?.some((team) => team.accountId === accountId)));
  const available = localLookup || cloudLookup;

  useEffect(() => {
    if (!signedIn && !localLookup) return;
    return subscribeToExtensionEventFeed(({ id }) => {
      if (id === accountEvents.changed.id) {
        void queryClient.invalidateQueries({ queryKey: cloudProjectCatalogKey });
      }
    });
  }, [signedIn, localLookup, queryClient]);

  const catalog = useQuery(catalogOptions(runtime, login, accountId, available));
  return {
    ...catalog,
    data: available ? catalog.data : undefined,
    signedIn,
    login,
    teamAccounts: status?.teamAccounts ?? [],
    teamProjects: status?.teamProjects ?? {},
    teamProjectOwners: status?.teamProjectOwners ?? {},
    accountId,
    signInRequired: Boolean(status?.signInRequired),
    scope: JSON.stringify([
      String(runtime.id),
      login?.managerOrigin,
      login?.accountId,
      login?.deviceId,
      scopeAccountId,
      available,
    ]),
    accountKnown: Boolean(status),
    accountUnconfirmed: fetching || Boolean(accountStatus.getSnapshot().error),
    membershipKnown: (available ? catalog.data?.membershipKnown : undefined) ?? status?.cloudProjectsLoaded,
  };
};
