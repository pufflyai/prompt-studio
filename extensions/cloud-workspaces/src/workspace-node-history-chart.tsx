import { Stack, Text } from "@chakra-ui/react";
import { EmptyState, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { NodeMonitoring } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface RunningNodesChartProps {
  nodes: NodeMonitoring | undefined;
  locale: string;
  t: Translate;
}

export function RunningNodesChart({ nodes, locale, t }: RunningNodesChartProps) {
  const history = nodes?.nodeHistory;
  const title = t("cloud-workspaces.monitoring-running-nodes", "Running nodes");
  const format = monitoringFormat(locale, t);
  let segment = 0;
  const points =
    history?.points.flatMap(({ time, value }) => {
      if (value !== null) return [{ time, value, segment }];
      segment += 1;
      return [];
    }) ?? [];
  const isolated = points.filter(
    ({ segment }, index) => points[index - 1]?.segment !== segment && points[index + 1]?.segment !== segment,
  );
  const color = chartColor("vis.categorical.1");

  return (
    <SimpleCard minW="0">
      <SimpleCardBody>
        <Stack gap="sm">
          <Text as="h2" textStyle="heading/S">
            {title}
          </Text>
          {history && points.length > 0 && (
            <Chart
              ariaLabel={t("cloud-workspaces.monitoring-ready-node-history", "Ready Kubernetes nodes over time")}
              height="3xs"
              definition={defineChart(
                {
                  marks: [
                    lineY(points, { x: "time", y: "value", z: "segment", stroke: color }),
                    decorative(dot(isolated, { x: "time", y: "value", fill: color })),
                  ],
                  scales: {
                    x: {
                      scale: scaleLinear().domain([history.start, history.end]),
                      axis: { ticks: { format: (time) => format.date.format(Number(time) * 1000) } },
                    },
                    y: {
                      scale: scaleLinear().domain([0, Math.max(1, ...points.map(({ value }) => value))]),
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
                      rows: point ? [{ label: title, value: format.number.format(point.datum.value) }] : [],
                    }),
                  },
                },
              )}
            />
          )}
          {history && points.length === 0 && (
            <EmptyState title={t("cloud-workspaces.monitoring-no-node-readings", "No node readings in this range.")} />
          )}
          {nodes && !history && (
            <EmptyState
              title={t("cloud-workspaces.monitoring-node-history-unavailable", "Node history is unavailable.")}
            />
          )}
          {!nodes && (
            <Text role="status" color="fg.muted">
              {t("cloud-workspaces.monitoring-loading-count", "Loading…")}
            </Text>
          )}
        </Stack>
      </SimpleCardBody>
    </SimpleCard>
  );
}
