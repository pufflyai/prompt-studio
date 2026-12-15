import { Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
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
  const historyTitle = t("cloud-workspaces.monitoring-compute-hourly", "GCP VM compute cost per hour");
  const history = cost?.history;
  let segment = 0;
  const points =
    history?.points.flatMap(({ time, hourlyUsd }) => {
      if (hourlyUsd !== null) return [{ time, hourlyUsd, segment }];
      segment += 1;
      return [];
    }) ?? [];
  const isolated = points.filter(
    ({ segment }, index) => points[index - 1]?.segment !== segment && points[index + 1]?.segment !== segment,
  );
  const color = chartColor("vis.categorical.2");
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
            {format.money(cost.monthlyUsd)}
          </Text>
          <Text color="fg.muted">
            {t(
              "cloud-workspaces.monitoring-gcp-estimate-basis",
              "Compute only, using Google Cloud on-demand list prices and 730 hours for the {{count}} observed VMs.",
              { count: format.number.format(cost.instances ?? 0) },
            )}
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
      {history && points.length > 0 && (
        <Chart
          ariaLabel={historyTitle}
          height="3xs"
          definition={defineChart(
            {
              marks: [
                lineY(points, { x: "time", y: "hourlyUsd", z: "segment", stroke: color }),
                decorative(dot(isolated, { x: "time", y: "hourlyUsd", fill: color })),
              ],
              scales: {
                x: {
                  scale: scaleLinear().domain([history.start, history.end]),
                  axis: { ticks: { format: (time) => format.date.format(Number(time) * 1000) } },
                },
                y: {
                  scale: scaleLinear().domain([0, Math.max(0.01, ...points.map(({ hourlyUsd }) => hourlyUsd))]),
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
                  title: point && format.date.format(point.datum.time * 1000),
                  rows: point ? [{ label: historyTitle, value: format.money(point.datum.hourlyUsd) }] : [],
                }),
              },
            },
          )}
        />
      )}
    </Stack>
  );
}
