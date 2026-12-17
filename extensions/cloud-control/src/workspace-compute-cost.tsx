import { Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { colorLegend, defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";

import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { ComputeCostMonitoring } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface WorkspaceComputeCostProps {
  cost?: ComputeCostMonitoring;
  locale: string;
  t: Translate;
}

export function WorkspaceComputeCost({ cost, locale, t }: WorkspaceComputeCostProps) {
  const format = monitoringFormat(locale, t);
  const title = t("cloud-workspaces.monitoring-monthly-cost", "Estimated monthly cost");
  const history = cost?.history;
  const points = history?.points ?? [];
  const accrued = t("cloud-workspaces.cost-accrued", "Month to date");
  const predicted = t("cloud-workspaces.cost-forecast", "Forecast");
  const date = new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "short", day: "numeric" });
  const reason = {
    "monitoring-disabled": t(
      "cloud-workspaces.monitoring-gcp-disabled",
      "Cloud monitoring is disabled on this deployment.",
    ),
    "monitoring-access": t(
      "cloud-workspaces.monitoring-gcp-access",
      "Sign in as a Cloud deployment operator to see VM costs.",
    ),
    "inventory-unavailable": t(
      "cloud-workspaces.monitoring-gcp-inventory-unavailable",
      "Cloud monitoring could not read GKE VM inventory.",
    ),
    "empty-inventory": t("cloud-workspaces.monitoring-gcp-no-instances", "No current GKE VM inventory is available."),
  };
  return (
    <Stack as="section" minW="0" gap="sm">
      <Text as="h2" textStyle="heading/S">
        {title}
      </Text>
      {cost === undefined && (
        <Text role="status" color="fg.muted">
          {t("cloud-workspaces.monitoring-loading-count", "Loading…")}
        </Text>
      )}
      {cost?.monthlyUsd != null && (
        <>
          <Text textStyle="heading/M" fontVariantNumeric="tabular-nums">
            {accrued} · {format.money(points.at(-1)?.costUsd ?? null)}
          </Text>
          <Text textStyle="label/M/medium">
            {predicted} · {format.money(cost.monthlyUsd)}
          </Text>
          <Text color="fg.muted">
            {t(
              "cloud-workspaces.cost-basis",
              "GKE compute at on-demand rates, projected to month end from average usage (UTC).",
            )}
            {history?.partial &&
              ` ${t("cloud-workspaces.cost-partial", "Missing periods are estimated from available observations.")}`}
          </Text>
        </>
      )}
      {cost?.monthlyUsd === null && (
        <EmptyState
          title={t("cloud-workspaces.monitoring-gcp-cost-unavailable", "GCP VM cost estimate is unavailable.")}
          description={
            cost.unpricedInstances > 0
              ? t(
                  "cloud-workspaces.monitoring-gcp-unpriced",
                  "{{count}} VMs are outside the estimate’s on-demand E2 pricing coverage.",
                  {
                    count: format.number.format(cost.unpricedInstances),
                  },
                )
              : reason[cost.reason ?? "inventory-unavailable"]
          }
        />
      )}
      {history && cost?.monthlyUsd != null && points.length > 0 && (
        <Chart
          ariaLabel={title}
          height="3xs"
          definition={defineChart(
            {
              marks: [
                lineY(points, { x: "time", y: "costUsd", color: () => accrued }),
                lineY(history.forecast, { x: "time", y: "costUsd", color: () => predicted, strokeDasharray: "5 4" }),
                dot(points.slice(-1), { x: "time", y: "costUsd", color: () => accrued }),
              ],
              color: {
                domain: [accrued, predicted],
                range: [chartColor("vis.categorical.3"), chartColor("vis.alert.warning")],
                legend: colorLegend({ placement: "bottom" }),
              },
              scales: {
                x: {
                  scale: scaleLinear().domain([history.start, history.end]),
                  axis: { ticks: { format: (time) => date.format(Number(time) * 1000) } },
                },
                y: {
                  scale: scaleLinear().domain([0, Math.max(0.01, cost.monthlyUsd)]),
                  axis: { ticks: { format: (value) => format.money(Number(value)) } },
                  grid: true,
                },
              },
            },
            {
              keyboard: true,
              focus: focusGroupX,
              tooltip: {
                use: tooltip,
                content: ([point]) => ({
                  title: point && date.format(point.datum.time * 1000),
                  rows: point
                    ? [
                        {
                          label: point.datum.time > points.at(-1)!.time ? predicted : accrued,
                          value: format.money(point.datum.costUsd),
                        },
                      ]
                    : [],
                }),
              },
            },
          )}
        />
      )}
    </Stack>
  );
}
