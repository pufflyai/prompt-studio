import { Box, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import type { PageParams } from "@pstdio/sdk/extensions";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { type DashboardDataSource, type DashboardDefinition, DashboardRenderer } from "@pstdio/ui/dashboard-renderer";
import { type ReactNode, useEffect, useState } from "react";
import type { Snapshot, WindowRange } from "./relay/model";
import { RelayMonitoringOverview } from "./relay/overview";
import { poll } from "./relay/poll";
import { ActivityChart, CostChart } from "./workspace-monitoring-chart";
import type {
  DeploymentCounts,
  MonitoringClient,
  MonitoringSummary,
  NodeMonitoring,
} from "./workspace-monitoring-client";
import { monitoringRange } from "./workspace-monitoring-range";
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
  relay?: Snapshot | null;
  costUnavailable?: boolean;
  notice?: ReactNode;
  range: string;
  locale: string;
  t: Translate;
}

export function WorkspaceMonitoringOverview({
  summary,
  counts,
  nodes,
  relay,
  costUnavailable,
  notice,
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

  const partial = monthly !== null && !!usage?.unpricedRuntimeMs;
  const costTitle = partial
    ? t("cloud-workspaces.monitoring-monthly-cost-partial", "Estimated monthly cost · partial")
    : t("cloud-workspaces.monitoring-monthly-cost", "Estimated monthly cost");
  const sources: DashboardDataSource[] = [
    {
      id: "psx-extensions",
      name: t("cloud-workspaces.monitoring-psx-extensions", "Extensions available on PSX"),
      metric: { value: formatCount(counts?.extensions) },
    },
    {
      id: "user-accounts",
      name: t("cloud-workspaces.monitoring-user-accounts", "User accounts"),
      metric: { value: formatCount(counts?.accounts) },
    },
  ];
  const definition: DashboardDefinition = {
    mode: "vertical",
    widgets: sources.map(({ id, name }, index) => ({
      id,
      kind: "metric",
      source: id,
      title: name,
      layout: { x: index * 6, y: 0, w: 6, h: 3 },
    })),
  };

  return (
    <ScrollArea flex="1" minH="0">
      <Stack pb="md" gap="0">
        {notice && (
          <Box px="md" pt="md">
            {notice}
          </Box>
        )}
        <DashboardRenderer value={definition} sources={sources} renderToolbar={() => null} />
        <Stack px="md" gap="lg">
          {/* Two `xs` widths, including the gap, match the dashboard's two-column minimum. */}
          <SimpleGrid minChildWidth="min(100%, calc({sizes.xs} - {spacing.md} / 2))" gap="md" alignItems="start">
            <Stack as="section" minW="0" gap="sm">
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
            <RunningNodesChart key={range} nodes={nodes} locale={locale} t={t} />
          </SimpleGrid>
          {summary && <WorkspaceTemplateBars rows={summary.runningByTemplate} locale={locale} t={t} />}
          <Stack as="section" minW="0" gap="sm">
            <Text as="h2" textStyle="heading/S">
              {costTitle}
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
                  "Set a default hourly rate in Cloud Control settings. Different template rates require per-template activity from the controller.",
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
          <RelayMonitoringOverview snapshot={relay} t={t} />
        </Stack>
      </Stack>
    </ScrollArea>
  );
}

const relayRanges = { hour: "1h", day: "24h", week: "7d" } satisfies Record<
  ReturnType<typeof monitoringRange>,
  WindowRange
>;

export function WorkspaceMonitoringDashboard(props: DashboardProps) {
  const { client, range, update, locale, t } = props;
  const [summary, setSummary] = useState<MonitoringSummary>();
  const [counts, setCounts] = useState<DeploymentCounts>();
  const [nodes, setNodes] = useState<NodeMonitoring>();
  const [relay, setRelay] = useState<Snapshot | null>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const relayRange = relayRanges[monitoringRange(range)];
  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const request = client.commands["relay.history"].query({ range: relayRange, section: "Overview" });
    const polling = poll(
      request,
      setRelay,
      () => setRelay(null),
      () => {},
    );
    return () => polling.stop();
  }, [client, relayRange, refresh]);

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
      <WorkspaceMonitoringOverview
        summary={summary}
        counts={counts}
        nodes={nodes}
        relay={relay}
        costUnavailable={!!error}
        notice={
          error && !dismissed ? (
            <MonitoringError
              message={error}
              t={t}
              retry={() => setRefresh((value) => value + 1)}
              dismiss={() => setDismissed(true)}
            />
          ) : undefined
        }
        range={range}
        locale={locale}
        t={t}
      />
    </Stack>
  );
}
