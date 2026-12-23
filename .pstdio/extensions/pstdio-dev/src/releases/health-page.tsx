import { useCommandQuery } from "@pstdio/sdk/extensions/react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useBenchmarks, useOpenLink } from "../webview/client";
import { healthAutomationChanged, healthChanged } from "./events";
import { HealthView } from "./health-view";

const refreshInterval = 5 * 60_000;
const historyKey = ["release-health"];
const historyEvents = [healthChanged, healthAutomationChanged];

export const HealthPage = () => {
  const { client } = useBenchmarks();
  const queryClient = useQueryClient();
  const open = useOpenLink();
  const history = useCommandQuery({
    queryKey: historyKey,
    command: () => client.commands["release-health.history"](),
    refreshOn: { client, events: historyEvents },
  });
  const refresh = useMutation({
    mutationFn: (releasesOnly: boolean) => client.commands["release-health.sync"]({ releasesOnly }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: historyKey }),
  });
  const requestRefresh = refresh.mutate;
  const lastRefresh = history.data?.sync?.finishedAt ?? history.data?.syncedAt;
  const idle = history.isSuccess && !history.data.syncing && !refresh.isPending;
  // The host suspends effects while the view is hidden. Recheck freshness on return.
  useEffect(() => {
    if (!idle) return;
    const age = lastRefresh ? Math.max(0, Date.now() - Date.parse(lastRefresh)) : refreshInterval;
    const timer = setTimeout(
      () => requestRefresh(Boolean(lastRefresh)),
      refresh.isError ? refreshInterval : Math.max(0, refreshInterval - age),
    );
    return () => clearTimeout(timer);
  }, [idle, lastRefresh, refresh.isError, requestRefresh]);
  return (
    <HealthView
      today={new Date().toISOString().slice(0, 10)}
      runs={history.data?.runs ?? []}
      pullRequestMergesDaily={history.data?.pullRequestMergesDaily ?? history.data?.pullRequestMerges}
      pullRequestMergesHourly={history.data?.pullRequestMergesHourly}
      pullRequestMergesError={history.data?.pullRequestMergesError}
      mergeThemes={history.data?.mergeThemes}
      mergeThemesError={history.data?.mergeThemesError}
      bugFailurePatterns={history.data?.bugFailurePatterns}
      bugFailurePatternsError={history.data?.bugFailurePatternsError}
      bugOriginCoverage={history.data?.bugOriginCoverage}
      publications={history.data?.publications}
      publicationsError={history.data?.publicationsError}
      syncedAt={history.data?.syncedAt}
      error={refresh.error?.message ?? history.error?.message ?? history.data?.error}
      refreshing={history.isLoading || refresh.isPending || Boolean(history.data?.syncing)}
      onRefresh={() => refresh.mutate(false)}
      onOpen={(url) => void open(url)}
    />
  );
};
