import { Flex, Grid, Stack, Text } from "@chakra-ui/react";
import type { PageParams } from "@pstdio/sdk/extensions";
import { EmptyState, ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { ActivityChart, CostChart } from "./workspace-monitoring-chart";
import type {
  DeploymentCounts,
  MonitoringClient,
  MonitoringSummary,
  NodeMonitoring,
} from "./workspace-monitoring-client";
import {
  MonitoringAction,
  MonitoringError,
  MonitoringRangeControl,
  monitoringFormat,
  type Translate,
} from "./workspace-monitoring-ui";
import { RunningNodesChart } from "./workspace-node-history-chart";
import { WorkspaceTemplateBars } from "./workspace-template-bars";

interface DashboardProps {
  client: MonitoringClient;
  range: string;
  update(params: PageParams): void;
  locale: string;
  t: Translate;
}

interface OverviewProps {
  summary?: MonitoringSummary;
  counts?: DeploymentCounts;
  nodes?: NodeMonitoring;
  costUnavailable?: boolean;
  range: string;
  locale: string;
  t: Translate;
}

export function WorkspaceMonitoringOverview({
  summary,
  counts,
  nodes,
  costUnavailable,
  range,
  locale,
  t,
}: OverviewProps) {
  const format = monitoringFormat(locale, t);
  const unavailable = t("cloud-workspaces.monitoring-unavailable", "Unavailable");
  const loading = t("cloud-workspaces.monitoring-loading-count", "Loading…");
  const formatCount = (value: number | null | undefined) => {
    if (value === undefined) return loading;
    if (value === null) return unavailable;
    return format.number.format(value);
  };

  const usage = summary?.usage;
  const monthly = summary?.monthlyCostUsd ?? null;
  let amount = loading;
  if (summary || costUnavailable) amount = format.money(monthly);

  const columns = { base: "minmax(0, 1fr)", lg: "repeat(2, minmax(0, 1fr))" };
  return (
    <Stack gap="lg">
      <Grid templateColumns={columns} gap="sm" alignItems="start">
        <SimpleCard minW="0">
          <SimpleCardBody>
            <Grid as="dl" m="0" templateColumns="repeat(2, minmax(0, 1fr))" gap="md">
              <Stack gap="xs">
                <Text as="dt" color="fg.muted">
                  {t("cloud-workspaces.monitoring-psx-extensions", "Extensions available on PSX")}
                </Text>
                <Text as="dd" textStyle="heading/M" fontVariantNumeric="tabular-nums">
                  {formatCount(counts?.extensions)}
                </Text>
              </Stack>
              <Stack gap="xs">
                <Text as="dt" color="fg.muted">
                  {t("cloud-workspaces.monitoring-user-accounts", "User accounts")}
                </Text>
                <Text as="dd" textStyle="heading/M" fontVariantNumeric="tabular-nums">
                  {formatCount(counts?.accounts)}
                </Text>
              </Stack>
            </Grid>
          </SimpleCardBody>
        </SimpleCard>
        <SimpleCard minW="0">
          <SimpleCardBody>
            <Stack gap="sm">
              <Text as="h2" textStyle="heading/S">
                {monthly !== null && usage?.unpricedRuntimeMs
                  ? t("cloud-workspaces.monitoring-monthly-cost-partial", "Estimated monthly cost · partial")
                  : t("cloud-workspaces.monitoring-monthly-cost", "Estimated monthly cost")}
              </Text>
              <Text textStyle="heading/M" fontVariantNumeric="tabular-nums">
                {amount}
              </Text>
              {monthly !== null && (
                <Text color="fg.muted">
                  {t("cloud-workspaces.monitoring-monthly-basis", "30-day projection based on the selected range.")}
                </Text>
              )}
              {summary && usage?.costUsd === null && (
                <Text color="fg.muted">
                  {t(
                    "cloud-workspaces.monitoring-cost-unavailable",
                    "Set a default hourly rate in Cloud Workspaces settings. Different template rates require per-template activity from the controller.",
                  )}
                </Text>
              )}
              {summary && monthly !== null && <CostChart key={range} buckets={summary.buckets} locale={locale} t={t} />}
              {!!usage?.unpricedRuntimeMs && (
                <Text color="fg.muted">
                  {t("cloud-workspaces.monitoring-missing-rates", "{{runtime}} without a rate", {
                    runtime: format.hours(usage.unpricedRuntimeMs),
                  })}
                </Text>
              )}
            </Stack>
          </SimpleCardBody>
        </SimpleCard>
      </Grid>
      <Grid templateColumns={columns} gap="lg" alignItems="start">
        <Stack gap="md" minW="0">
          <Stack as="section" gap="sm">
            <Text as="h2" textStyle="heading/S">
              {t("cloud-workspaces.history-running-title", "Running workspaces")}
            </Text>
            {summary && summary.points.length > 0 && (
              <ActivityChart
                key={range}
                points={summary.points}
                peak={summary.peak}
                from={summary.from}
                to={summary.to}
                locale={locale}
                t={t}
              />
            )}
            {((costUnavailable && !summary) || summary?.points.length === 0) && (
              <EmptyState
                title={t(
                  "cloud-workspaces.monitoring-workspace-history-unavailable",
                  "Workspace history is unavailable.",
                )}
              />
            )}
            {!summary && !costUnavailable && (
              <Text role="status" color="fg.muted">
                {loading}
              </Text>
            )}
          </Stack>
          {summary && <WorkspaceTemplateBars rows={summary.runningByTemplate} locale={locale} t={t} />}
        </Stack>
        <RunningNodesChart key={range} nodes={nodes} locale={locale} t={t} />
      </Grid>
    </Stack>
  );
}

export function WorkspaceMonitoringDashboard(props: DashboardProps) {
  const { client, range, update, locale, t } = props;
  const [summary, setSummary] = useState<MonitoringSummary>();
  const [counts, setCounts] = useState<DeploymentCounts>();
  const [nodes, setNodes] = useState<NodeMonitoring>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const request = client.commands["deployed.monitoring-summary"].query({ range });
    const countQuery = client.commands["deployed.monitoring-counts"].query(undefined);
    const nodeQuery = client.commands["deployed.monitoring-active-nodes"].query({ range });
    const loadSummary = async () => {
      try {
        const value = await request.refresh(abort.signal);
        if (abort.signal.aborted) return;
        setSummary(value);
        setError(undefined);
        setDismissed(false);
      } catch (error) {
        if (!abort.signal.aborted) setError(error instanceof Error ? error.message : String(error));
      }
    };
    const loadCounts = async () => {
      try {
        const value = await countQuery.refresh(abort.signal);
        if (!abort.signal.aborted) setCounts(value);
      } catch {
        if (!abort.signal.aborted) setCounts({ extensions: null, accounts: null });
      }
    };
    const loadNodes = async () => {
      try {
        const value = await nodeQuery.refresh(abort.signal);
        if (!abort.signal.aborted) setNodes(value);
      } catch {
        if (!abort.signal.aborted) setNodes({ activeNodes: null });
      }
    };
    const load = async () => {
      if (loading) return;
      loading = true;
      await Promise.all([loadSummary(), loadCounts(), loadNodes()]);
      loading = false;
    };
    const refreshVisible = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refreshVisible, 30_000);
    document.addEventListener("visibilitychange", refreshVisible);
    void load();
    return () => {
      abort.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [client, range, refresh]);

  return (
    <Stack h="full" minH="0" gap="0">
      <Stack as="header" gap="sm" p="md" flexShrink={0} borderBottomWidth="1px">
        <Flex justify="space-between" align="center" gap="sm" wrap="wrap">
          <Text color="fg.muted" textStyle="label/S/regular">
            {summary?.name}
          </Text>
          <Flex align="center" gap="xs" wrap="wrap">
            <MonitoringRangeControl range={range} onChange={(value) => update({ "monitoring-range": value })} t={t} />
            <MonitoringAction
              label={t("cloud-workspaces.refresh", "Refresh")}
              icon="refresh"
              onClick={() => {
                setDismissed(false);
                setRefresh((value) => value + 1);
              }}
            />
          </Flex>
        </Flex>
      </Stack>
      <ScrollArea flex="1" minH="0">
        <Stack p="md" gap="md">
          {error && !dismissed && (
            <MonitoringError
              message={error}
              t={t}
              retry={() => setRefresh((value) => value + 1)}
              dismiss={() => setDismissed(true)}
            />
          )}
          <WorkspaceMonitoringOverview
            summary={summary}
            counts={counts}
            nodes={nodes}
            costUnavailable={!!error}
            range={range}
            locale={locale}
            t={t}
          />
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
