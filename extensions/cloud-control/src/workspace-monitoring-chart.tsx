import { Chart, chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { MonitoringSummary } from "./workspace-monitoring-client";
import { monitoringFormat, type Translate } from "./workspace-monitoring-ui";

interface ActivityChartProps extends Pick<MonitoringSummary, "points" | "peak" | "from" | "to"> {
  locale: string;
  t: Translate;
}

export function ActivityChart({ points, peak, from, to, locale, t }: ActivityChartProps) {
  const format = monitoringFormat(locale, t);
  const title = t("cloud-workspaces.history-running-title", "Running workspaces");
  const color = chartColor("vis.categorical.1");
  const steps = points.flatMap((point, index) => {
    const previous = points[index - 1];
    const sample = { ...point, key: `sample:${point.time}` };
    return previous ? [{ time: point.time, count: previous.count, key: `step:${point.time}` }, sample] : [sample];
  });

  return (
    <Chart
      ariaLabel={t("cloud-workspaces.history-accessible-plot", "Running workspaces over time")}
      height="3xs"
      definition={defineChart(
        {
          marks: [
            decorative(lineY(steps, { x: "time", y: "count", key: "key", stroke: color })),
            decorative(dot(points.length === 1 ? points : [], { x: "time", y: "count", fill: color })),
            // Only observations, including the new count at a step boundary, participate in focus.
            lineY(points, { x: "time", y: "count", key: "time", strokeOpacity: 0 }),
          ],
          scales: {
            x: {
              scale: scaleLinear().domain([from, to]),
              axis: { ticks: { format: (time) => format.date.format(Number(time)) } },
            },
            y: { scale: scaleLinear().domain([0, Math.max(1, peak)]), grid: true },
          },
        },
        {
          keyboard: true,
          focus: focusGroupX,
          tooltip: {
            use: tooltip,
            content: ([point]) => ({
              title: point && new Date(point.datum.time).toLocaleString(locale),
              rows: point ? [{ label: title, value: format.number.format(point.datum.count) }] : [],
            }),
          },
        },
      )}
    />
  );
}
