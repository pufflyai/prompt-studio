import type { DeviceLogin } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery, getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { createRuntimeState } from "@/lib/sync/runtime-state";
import { createAccountQuerySources } from "./account-query-sources";

/** Reuse the mandatory identity guard and its independent runtime lifetime. */
export const getAccountQuerySources = createRuntimeState(
  (runtime) =>
    createAccountQuerySources({
      queries: getDashboardScopedQueries(runtime),
      account: getDashboardAccountStatusQuery(runtime),
      client: getRuntimeApiClient(runtime),
    }),
  (sources) => sources.dispose(),
);

export const useAccountDevices = ({ accountId, managerOrigin }: Pick<DeviceLogin, "accountId" | "managerOrigin">) =>
  useScopedQuery(
    getAccountQuerySources(getRuntimeCollections()).source({ service: "devices", accountId, managerOrigin }),
  );
