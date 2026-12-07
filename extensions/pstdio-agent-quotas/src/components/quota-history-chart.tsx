import { colorLegend, defineChart, dot, lineY, ruleY, text } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { Chart } from "@tanstack/charts/react/tooltip";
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
  const foreground = "var(--pstdio-vis-axis, var(--ui-foreground))";
  const muted = "var(--pstdio-vis-text-secondary, var(--ui-muted-foreground))";
  const colors = [
    "var(--pstdio-vis-categorical-3, var(--ui-primary))",
    "var(--pstdio-vis-alert-warning, var(--pstdio-fg-warning))",
    foreground,
  ];
  const labels = [
    { time: start, label, anchor: "start", offset: -25, fill: foreground },
    { time: start, label: leftLabel, anchor: "start", offset: -10, fill: muted },
    { time: end, label: resetLabel, anchor: "end", offset: -10, fill: muted },
  ] as const;
  const definition = defineChart(
    {
      theme: {
        foreground,
        muted,
        grid: "var(--pstdio-vis-grid, var(--ui-border))",
        background: "var(--ui-background)",
        palette: colors,
      },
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
    <div className="quota-chart">
      <Chart
        definition={definition}
        style={{ height: "100%" }}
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
    </div>
  );
};
