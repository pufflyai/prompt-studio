import { Flex, Grid, Stack, Text } from "@chakra-ui/react";
import type { PageParams } from "@pstdio/sdk/extensions";
import { ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { ActivityChart, CostChart } from "./workspace-monitoring-chart";
import type { MonitoringClient, MonitoringSummary, NodeMonitoring } from "./workspace-monitoring-client";
import {
  Metric,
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
  summary: MonitoringSummary;
  nodes: NodeMonitoring | undefined;
  range: string;
  locale: string;
  t: Translate;
}

function ActiveNodeMetric({ nodes, locale, t }: Omit<OverviewProps, "summary" | "range">) {
  const activeNodes = nodes?.activeNodes;
  const format = monitoringFormat(locale, t);
  let value = t("cloud-workspaces.monitoring-unavailable", "Unavailable");
  if (activeNodes === undefined) value = t("cloud-workspaces.monitoring-loading-count", "Loading…");
  if (typeof activeNodes === "number") value = format.number.format(activeNodes);
  return <Metric label={t("cloud-workspaces.monitoring-active-nodes", "Active cluster nodes")} value={value} />;
}

export function WorkspaceMonitoringOverview(props: OverviewProps) {
  const { summary, nodes, range, locale, t } = props;
  const { usage } = summary;
  const format = monitoringFormat(locale, t);
  return (
    <>
      <Grid templateColumns={{ base: "repeat(2, minmax(0, 1fr))", lg: "repeat(5, minmax(0, 1fr))" }} gap="sm">
        <Metric
          label={t("cloud-workspaces.history-running-now", "Running now")}
          value={format.number.format(summary.running)}
        />
        <ActiveNodeMetric nodes={nodes} locale={locale} t={t} />
        <Metric
          label={t("cloud-workspaces.history-peak", "Peak in range")}
          value={format.number.format(summary.peak)}
        />
        <Metric
          label={t("cloud-workspaces.monitoring-runtime", "Ready time in range")}
          value={format.hours(usage.runtimeMs)}
        />
        <Metric
          label={
            usage.unpricedRuntimeMs && usage.costUsd !== null
              ? t("cloud-workspaces.monitoring-estimate-partial", "Estimated compute cost · partial")
              : t("cloud-workspaces.monitoring-estimate", "Estimated compute cost")
          }
          value={format.money(usage.costUsd)}
        />
      </Grid>
      <WorkspaceTemplateBars rows={summary.runningByTemplate} locale={locale} t={t} />
      <Grid
        templateColumns={{ base: "minmax(0, 1fr)", lg: "repeat(2, minmax(0, 1fr))", xl: "repeat(3, minmax(0, 1fr))" }}
        gap="sm"
      >
        <SimpleCard minW="0">
          <SimpleCardBody>
            <Stack gap="sm">
              <Text as="h2" textStyle="heading/S">
                {t("cloud-workspaces.history-running-title", "Running workspaces")}
              </Text>
              <ActivityChart key={range} points={summary.points} peak={summary.peak} locale={locale} t={t} />
            </Stack>
          </SimpleCardBody>
        </SimpleCard>
        <RunningNodesChart key={range} nodes={nodes} locale={locale} t={t} />
        <SimpleCard minW="0">
          <SimpleCardBody>
            <Stack gap="sm">
              <Text as="h2" textStyle="heading/S">
                {t("cloud-workspaces.monitoring-estimate", "Estimated compute cost")}
              </Text>
              {usage.costUsd === null ? (
                <Text color="fg.muted">
                  {t(
                    "cloud-workspaces.monitoring-cost-unavailable",
                    "Set a default hourly rate in Cloud Workspaces settings. Different template rates require per-template activity from the controller.",
                  )}
                </Text>
              ) : (
                <CostChart key={range} buckets={summary.buckets} locale={locale} t={t} />
              )}
              {usage.unpricedRuntimeMs > 0 && (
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
    </>
  );
}

export function WorkspaceMonitoringDashboard(props: DashboardProps) {
  const { client, range, update, locale, t } = props;
  const [summary, setSummary] = useState<MonitoringSummary>();
  const [nodes, setNodes] = useState<NodeMonitoring>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const request = client.commands["deployed.monitoring-summary"].query({ range });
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
      await Promise.all([loadSummary(), loadNodes()]);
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
          {!error && !summary && (
            <Text role="status" color="fg.muted">
              {t("cloud-workspaces.monitoring-loading", "Loading workspace monitoring…")}
            </Text>
          )}
          {!summary && nodes && (
            <>
              <ActiveNodeMetric nodes={nodes} locale={locale} t={t} />
              <RunningNodesChart key={range} nodes={nodes} locale={locale} t={t} />
            </>
          )}
          {summary && (
            <WorkspaceMonitoringOverview summary={summary} nodes={nodes} range={range} locale={locale} t={t} />
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
