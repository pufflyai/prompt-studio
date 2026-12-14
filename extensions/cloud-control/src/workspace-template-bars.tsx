import { Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { barX, defineChart } from "@tanstack/charts";
import { focusNearestY } from "@tanstack/charts/focus";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { MonitoringSummary } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface WorkspaceTemplateBarsProps {
  rows: MonitoringSummary["runningByTemplate"];
  locale: string;
  t: Translate;
}

export function WorkspaceTemplateBars({ rows, locale, t }: WorkspaceTemplateBarsProps) {
  const format = monitoringFormat(locale, t);
  const title = t("cloud-workspaces.monitoring-template-title", "Running workspaces by template");
  const countLabel = t("cloud-workspaces.history-running-title", "Running workspaces");
  const maxCount = Math.max(1, ...(rows?.map(({ count }) => count) ?? []));
  const step = Math.ceil(maxCount / 5);
  const ticks = Array.from({ length: Math.ceil(maxCount / step) }, (_, index) => index * step).concat(maxCount);
  return (
    <Stack as="section" minW="0" gap="sm">
      <Text as="h2" textStyle="heading/S">
        {title}
      </Text>
      {rows === null && (
        <EmptyState
          title={t(
            "cloud-workspaces.monitoring-template-unavailable",
            "The controller did not report template counts.",
          )}
        />
      )}
      {rows?.length === 0 && (
        <EmptyState title={t("cloud-workspaces.monitoring-none-running", "No workspaces are running.")} />
      )}
      {!!rows?.length && (
        <Chart
          ariaLabel={title}
          height={`${Math.max(112, rows.length * 28 + 40)}px`}
          definition={defineChart(
            {
              marks: [
                barX(rows, { x: "count", y: "template", fill: chartColor("vis.categorical.1"), maxThickness: 18 }),
              ],
              scales: {
                x: {
                  scale: scaleLinear().domain([0, maxCount]),
                  axis: { ticks: { values: ticks, format: (value) => format.number.format(Number(value)) } },
                  grid: true,
                },
                y: {
                  scale: scaleBand,
                  axis: {
                    ticks: {
                      format: (value) => {
                        const label = String(value);
                        return label.length > 16 ? `${label.slice(0, 10)}…${label.slice(-5)}` : label;
                      },
                    },
                  },
                },
              },
            },
            {
              keyboard: true,
              focus: focusNearestY,
              tooltip: {
                use: tooltip,
                content: ([point]) => ({
                  title: point?.datum.template,
                  rows: point ? [{ label: countLabel, value: format.number.format(point.datum.count) }] : [],
                }),
              },
            },
          )}
        />
      )}
    </Stack>
  );
}
