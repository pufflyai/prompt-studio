import { Box, Flex, SimpleGrid, Stack, Text } from "@chakra-ui/react";
import type { PageParams } from "@pstdio/sdk/extensions";
import { EmptyState, ScrollArea } from "@pstdio/ui";
import { type DashboardDataSource, type DashboardDefinition, DashboardRenderer } from "@pstdio/ui/dashboard-renderer";
import { type ReactNode, useEffect, useState } from "react";
import { gcpComputeCostUnavailable } from "./gcp-compute-cost";
import { MonitoringPeriodGuard, MonitoringPeriodPicker } from "./monitoring-period-picker";
import type { Snapshot, WindowRange } from "./relay/model";
import { RelayMonitoringOverview } from "./relay/overview";
import { poll } from "./relay/poll";
import { WorkspaceComputeCost } from "./workspace-compute-cost";
import { ActivityChart } from "./workspace-monitoring-chart";
import type {
  ComputeCostMonitoring,
  DeploymentCounts,
  MonitoringClient,
  MonitoringSummary,
  NodeMonitoring,
} from "./workspace-monitoring-client";
import { monitoringRange } from "./workspace-monitoring-range";
import { MonitoringAction, MonitoringError, monitoringFormat, type Translate } from "./workspace-monitoring-ui";
import { RunningNodesChart } from "./workspace-node-history-chart";
import { WorkspaceTemplateChart } from "./workspace-template-chart";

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
  relayCharts?: Snapshot | null;
  cost?: ComputeCostMonitoring;
  historyUnavailable?: boolean;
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
  relayCharts,
  cost,
  historyUnavailable,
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
    <ScrollArea flex="1" w="full" minW="0" minH="0" contentProps={{ width: "full" }}>
      <Stack pb="md" gap="0">
        {notice && (
          <Box px="md" pt="md">
            {notice}
          </Box>
        )}
        <DashboardRenderer value={definition} sources={sources} renderToolbar={() => null} />
        <Stack px="md" gap="lg">
          {/* Keep the two pairs together even on wide displays. */}
          <SimpleGrid
            minChildWidth="min(100%, max({sizes.2xs}, calc(50% - {spacing.md} / 2)))"
            gap="md"
            alignItems="start"
          >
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
              {((historyUnavailable && !summary) || summary?.points.length === 0) && (
                <EmptyState
                  title={t(
                    "cloud-workspaces.monitoring-workspace-history-unavailable",
                    "Workspace history is unavailable.",
                  )}
                />
              )}
              {!summary && !historyUnavailable && (
                <Text role="status" color="fg.muted">
                  {loading}
                </Text>
              )}
            </Stack>
            <RunningNodesChart key={range} nodes={nodes} locale={locale} t={t} />
            {summary && <WorkspaceTemplateChart summary={summary} locale={locale} t={t} />}
            <WorkspaceComputeCost cost={cost} locale={locale} t={t} />
          </SimpleGrid>
          <RelayMonitoringOverview snapshot={relay} charts={relayCharts} t={t} />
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
  return (
    <MonitoringPeriodGuard
      range={props.range}
      t={props.t}
      onChange={(value) => props.update({ "monitoring-range": value })}
    >
      <DashboardContent {...props} />
    </MonitoringPeriodGuard>
  );
}
function DashboardContent(props: DashboardProps) {
  const { client, range, update, locale, t } = props;
  const [summary, setSummary] = useState<MonitoringSummary>();
  const [counts, setCounts] = useState<DeploymentCounts>();
  const [nodes, setNodes] = useState<NodeMonitoring>();
  const [cost, setCost] = useState<ComputeCostMonitoring>();
  const [relay, setRelay] = useState<Snapshot | null>();
  const [relayCharts, setRelayCharts] = useState<Snapshot | null>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  const relayRange = relayRanges[monitoringRange(range)];
  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const health = poll(
      client.commands["relay.history"].query({ range: relayRange, timeRange: range, section: "Health" }),
      setRelay,
      () => setRelay(null),
      () => {},
    );
    const charts = poll(
      client.commands["relay.history"].query({ range: relayRange, timeRange: range, section: "Charts" }),
      setRelayCharts,
      () => setRelayCharts(null),
      () => {},
    );
    return () => {
      health.stop();
      charts.stop();
    };
  }, [client, range, relayRange, refresh]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const request = client.commands["deployed.monitoring-summary"].query({ range });
    const countQuery = client.commands["deployed.monitoring-counts"].query(undefined);
    const nodeQuery = client.commands["deployed.monitoring-active-nodes"].query({ range });
    const costQuery = client.commands["deployed.monitoring-compute-cost"].query(undefined);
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
    const loadCost = async () => {
      try {
        const value = await costQuery.refresh(abort.signal);
        if (!abort.signal.aborted) setCost(value);
      } catch {
        if (!abort.signal.aborted) setCost(gcpComputeCostUnavailable);
      }
    };
    const load = async () => {
      if (loading) return;
      loading = true;
      await Promise.all([loadSummary(), loadCounts(), loadNodes(), loadCost()]);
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
            <MonitoringPeriodPicker range={range} onChange={(value) => update({ "monitoring-range": value })} t={t} />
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
        relayCharts={relayCharts}
        cost={cost}
        historyUnavailable={!!error}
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
