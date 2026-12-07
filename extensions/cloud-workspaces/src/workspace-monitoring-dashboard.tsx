import { Grid, Text } from "@chakra-ui/react";
import type { PageParams } from "@pstdio/sdk/extensions";
import { ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { ActivityChart, CostChart } from "./workspace-monitoring-chart";
import type { MonitoringClient, MonitoringSummary } from "./workspace-monitoring-client";
import {
  Metric,
  MonitoringAction,
  MonitoringError,
  MonitoringRangeControl,
  monitoringFormat,
  type Translate,
} from "./workspace-monitoring-ui";

interface DashboardProps {
  client: MonitoringClient;
  range: string;
  update(params: PageParams): void;
  locale: string;
  t: Translate;
}

function Overview(props: { summary: MonitoringSummary; range: string; locale: string; t: Translate }) {
  const { summary, range, locale, t } = props;
  const { usage } = summary;
  const format = monitoringFormat(locale, t);
  return (
    <>
      <Grid templateColumns={{ base: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" }} gap="sm">
        <Metric
          label={t("cloud-workspaces.history-running-now", "Running now")}
          value={format.number.format(summary.running)}
        />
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
      <Grid templateColumns={{ base: "minmax(0, 1fr)", lg: "repeat(2, minmax(0, 1fr))" }} gap="sm">
        <SimpleCard style={{ minWidth: 0 }}>
          <SimpleCardBody>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
              <Text as="h2" textStyle="heading/S">
                {t("cloud-workspaces.history-running-title", "Running workspaces")}
              </Text>
              <ActivityChart key={range} points={summary.points} peak={summary.peak} locale={locale} t={t} />
            </div>
          </SimpleCardBody>
        </SimpleCard>
        <SimpleCard style={{ minWidth: 0 }}>
          <SimpleCardBody>
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
              <Text as="h2" textStyle="heading/S">
                {t("cloud-workspaces.monitoring-estimate", "Estimated compute cost")}
              </Text>
              {usage.costUsd === null ? (
                <p style={{ color: "var(--ui-muted-foreground)" }}>
                  {t(
                    "cloud-workspaces.monitoring-cost-unavailable",
                    "Set a default hourly rate in Cloud Workspaces settings. Different template rates require per-template activity from the controller.",
                  )}
                </p>
              ) : (
                <CostChart key={range} buckets={summary.buckets} locale={locale} t={t} />
              )}
              {usage.unpricedRuntimeMs > 0 && (
                <p style={{ color: "var(--ui-muted-foreground)" }}>
                  {t("cloud-workspaces.monitoring-missing-rates", "{{runtime}} without a rate", {
                    runtime: format.hours(usage.unpricedRuntimeMs),
                  })}
                </p>
              )}
            </div>
          </SimpleCardBody>
        </SimpleCard>
      </Grid>
    </>
  );
}

export function WorkspaceMonitoringDashboard(props: DashboardProps) {
  const { client, range, update, locale, t } = props;
  const [summary, setSummary] = useState<MonitoringSummary>();
  const [error, setError] = useState<string>();
  const [dismissed, setDismissed] = useState(false);
  const [refresh, setRefresh] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: The retry counter explicitly starts a fresh read.
  useEffect(() => {
    const abort = new AbortController();
    let loading = false;
    const request = client.commands["deployed.monitoring-summary"].query({ range });
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const value = await request.refresh(abort.signal);
        if (abort.signal.aborted) return;
        setSummary(value);
        setError(undefined);
        setDismissed(false);
      } catch (error) {
        if (!abort.signal.aborted) setError(error instanceof Error ? error.message : String(error));
      } finally {
        loading = false;
      }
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
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, gap: 0 }}>
      <header
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-lg)",
          padding: "var(--pstdio-space-xl)",
          flexShrink: "0",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "var(--pstdio-space-lg)",
            flexWrap: "wrap",
          }}
        >
          <Text color="fg.muted" textStyle="label/S/regular">
            {summary?.name}
          </Text>
          <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            <MonitoringRangeControl range={range} onChange={(value) => update({ "monitoring-range": value })} t={t} />
            <MonitoringAction
              label={t("cloud-workspaces.refresh", "Refresh")}
              icon="refresh"
              onClick={() => {
                setDismissed(false);
                setRefresh((value) => value + 1);
              }}
            />
          </div>
        </div>
      </header>
      <ScrollArea flex="1" minH="0">
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            padding: "var(--pstdio-space-xl)",
            gap: "var(--pstdio-space-xl)",
          }}
        >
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
          {summary && <Overview summary={summary} range={range} locale={locale} t={t} />}
        </div>
      </ScrollArea>
    </div>
  );
}
