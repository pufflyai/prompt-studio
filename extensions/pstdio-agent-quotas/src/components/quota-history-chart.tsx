import { Chart, chartColor } from "@pstdio/ui/charts";
import { colorLegend, defineChart, dot, lineY, ruleY, text } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";

interface Point {
  time: number;
  used: number;
}
interface QuotaHistoryChartProps {
  provider: string;
  label: string;
  leftLabel: string;
  resetLabel?: string;
  history: Point[];
  forecast: Point[];
  start: number;
  end: number;
}

export const QuotaHistoryChart = (props: QuotaHistoryChartProps) => {
  const { provider, label, leftLabel, resetLabel, history, forecast, start, end } = props;
  const projected = forecast.at(-1)?.used ?? 100;
  const maxUsed = Math.max(100, Math.ceil(projected / 50) * 50);
  const date = (value: number) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const tick = (value: number) =>
    end - start < 86400000
      ? new Date(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : date(value);
  const series = ["Usage", "Forecast", "Limit"];
  const colors = [chartColor("vis.categorical.3"), chartColor("vis.alert.warning"), chartColor("vis.axis")];
  const muted = chartColor("vis.text.secondary");
  const labels = [
    { time: start, label, anchor: "start", offset: -25, fill: chartColor("vis.axis") },
    { time: start, label: leftLabel, anchor: "start", offset: -10, fill: muted },
    { time: end, label: resetLabel, anchor: "end", offset: -10, fill: muted },
  ] as const;
  const definition = defineChart(
    {
      // The plot's top margin holds the labels without covering the data.
      margin: { top: 36 },
      clip: false,
      marks: [
        decorative(
          text(labels, {
            x: "time",
            y: () => maxUsed,
            text: "label",
            dy: (annotation) => annotation.offset,
            anchor: (annotation) => annotation.anchor,
            fill: (annotation) => annotation.fill,
          }),
        ),
        lineY(history, { x: "time", y: "used", color: () => "Usage" }),
        lineY(forecast, { x: "time", y: "used", color: () => "Forecast" }),
        decorative(ruleY([100], { color: () => "Limit" })),
        dot(history.slice(-1), { x: "time", y: "used", color: () => "Usage" }),
      ],
      scales: {
        x: { scale: scaleLinear().domain([start, end]), axis: { ticks: { format: tick } } },
        y: {
          scale: scaleLinear().domain([0, maxUsed]),
          grid: true,
          axis: { ticks: { format: (value: number) => `${Math.round(value)}%` } },
        },
      },
      color: { domain: series, range: colors, legend: colorLegend({ placement: "bottom", itemWidth: 64 }) },
    },
    { keyboard: true, focus: focusGroupX, tooltip: { use: tooltip } },
  );
  return (
    <Chart
      definition={definition}
      height="3xs"
      ariaLabel={[`${provider} ${label} quota history, percentage used`, leftLabel, resetLabel]
        .filter(Boolean)
        .join(", ")}
      renderTooltipBody={({ primaryPoint }) => {
        const point = primaryPoint?.datum as Point | undefined;
        return (
          point && (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
              <p>{new Date(point.time).toLocaleString()}</p>
              <p>
                {primaryPoint?.groupLabel ?? "Usage"}: {Math.round(point.used)}% used
              </p>
            </div>
          )
        );
      }}
    />
  );
};
