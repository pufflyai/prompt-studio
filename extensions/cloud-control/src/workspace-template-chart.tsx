import { Stack, Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { Chart } from "@pstdio/ui/charts";
import { colorLegend, colorLegendItems, defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { MonitoringSummary } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface WorkspaceTemplateChartProps {
  summary: Pick<MonitoringSummary, "templateHistory" | "from" | "to">;
  locale: string;
  t: Translate;
}

const legend = colorLegend({
  placement: "bottom",
  items: colorLegendItems({
    indicator: { shape: "line" },
    label: {
      format: (value) => {
        const name = String(value);
        return name.length > 20 ? `${name.slice(0, 12)}…${name.slice(-7)}` : name;
      },
    },
  }),
});

export function WorkspaceTemplateChart({
  summary: { templateHistory, from, to },
  locale,
  t,
}: WorkspaceTemplateChartProps) {
  const format = monitoringFormat(locale, t);
  const title = t("cloud-workspaces.monitoring-template-title", "Running workspaces by template");
  const series = templateHistory?.filter(({ points }) => points.length > 0) ?? [];
  const points = series.flatMap(({ template, points }) =>
    points.map((point) => ({ ...point, template, key: JSON.stringify([template, point.time]) })),
  );
  const steps = series.flatMap(({ template, points }) =>
    points.flatMap((point, index) => {
      const sample = { ...point, template, key: JSON.stringify([template, point.time, "sample"]) };
      const previous = points[index - 1];
      if (!previous) return [sample];
      return [{ ...sample, count: previous.count, key: JSON.stringify([template, point.time, "step"]) }, sample];
    }),
  );
  const isolated = series.flatMap(({ template, points }) => (points.length === 1 ? [{ ...points[0]!, template }] : []));
  const peak = points.reduce((highest, { count }) => Math.max(highest, count), 1);
  const spacing = Math.ceil(peak / 5);
  const ticks = Array.from({ length: Math.ceil(peak / spacing) }, (_, index) => index * spacing).concat(peak);
  return (
    <Stack as="section" minW="0" gap="sm">
      <Text as="h2" textStyle="heading/S">
        {title}
      </Text>
      {templateHistory === null && (
        <EmptyState
          title={t(
            "cloud-workspaces.monitoring-template-unavailable",
            "The controller did not report template counts.",
          )}
        />
      )}
      {templateHistory !== null && points.length === 0 && (
        <EmptyState title={t("cloud-workspaces.monitoring-none-running", "No workspaces ran in this range.")} />
      )}
      {points.length > 0 && (
        <Chart
          ariaLabel={title}
          height="2xs"
          definition={defineChart(
            {
              marks: [
                decorative(lineY(steps, { x: "time", y: "count", z: "template", color: "template", key: "key" })),
                decorative(dot(isolated, { x: "time", y: "count", color: "template" })),
                lineY(points, {
                  x: "time",
                  y: "count",
                  z: "template",
                  color: "template",
                  key: "key",
                  strokeOpacity: 0,
                }),
              ],
              scales: {
                x: {
                  scale: scaleLinear().domain([from, to]),
                  axis: { ticks: { format: (value) => format.date.format(Number(value)) } },
                },
                y: {
                  scale: scaleLinear().domain([0, peak]),
                  axis: { ticks: { values: ticks, format: (value) => format.number.format(Number(value)) } },
                  grid: true,
                },
              },
              color: { domain: series.map(({ template }) => template), legend },
            },
            {
              keyboard: true,
              focus: focusGroupX,
              tooltip: {
                use: tooltip,
                content: ([focused]) => {
                  if (!focused) return { rows: [] };
                  const { time } = focused.datum;
                  const rows = series.flatMap(({ template, points }) => {
                    const end = points.at(-1);
                    if (!end || time > end.time) return [];
                    const sample = points.findLast((point) => point.time <= time);
                    return sample ? [{ label: template, value: format.number.format(sample.count) }] : [];
                  });
                  return { title: new Date(time).toLocaleString(locale), rows };
                },
              },
            },
          )}
        />
      )}
    </Stack>
  );
}
