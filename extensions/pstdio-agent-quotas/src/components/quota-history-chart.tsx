import { HStack, Stack, Text } from "@chakra-ui/react";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY, ruleY, text } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";

import { formatProjection } from "../format";
import { useT } from "../translations";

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
  crossing?: number;
  start: number;
  end: number;
}

export const QuotaHistoryChart = (props: QuotaHistoryChartProps) => {
  const { provider, label, leftLabel, resetLabel, history, forecast, crossing, start, end } = props;
  const current = history.at(-1)!;
  const endpoint = forecast.at(-1);
  const projected = endpoint?.used ?? 100;
  const maxUsed = Math.max(100, Math.ceil(projected / 50) * 50);
  const date = (value: number) => new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const tick = (value: number) =>
    end - start < 86400000
      ? new Date(value).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
      : date(value);
  const t = useT();
  const usage = t("chart.usage", "Usage");
  const projection = t("chart.forecast", "Forecast");
  const ceiling = t("chart.limit", "Limit");
  const actualColor = chartColor("vis.categorical.3");
  const forecastColor = chartColor("vis.categorical.1");
  const ceilingColor = chartColor("vis.axis");
  const projectedLabel = endpoint
    ? t("details.projected", "{{percent}}% projected use", { percent: formatProjection(projected) })
    : undefined;
  const crossingLabel =
    crossing === undefined ? undefined : t("chart.crossing", "Limit at {{time}}", { time: tick(crossing) });
  // Stagger close labels above the line so a steep last observation cannot cross the balance.
  const close = endpoint && projected - current.used < maxUsed * 0.18;
  // Early in the period there is no room to the left. Keep the balance
  // below a rising forecast and its crossing ring, clear of the horizontal axis.
  const early = current.time - start < (end - start) / 3;
  const beside = early && (crossing !== undefined || current.used >= maxUsed * 0.1);
  const labels = [
    {
      ...current,
      label: leftLabel,
      anchor: early ? "start" : "end",
      dx: beside ? 10 : 0,
      offset: beside ? 4 : -15,
      fill: actualColor,
    },
    {
      time: end,
      used: projected,
      label: projectedLabel,
      anchor: "end",
      dx: 0,
      offset: close ? -34 : -15,
      fill: forecastColor,
    },
  ] as const;
  const definition = defineChart(
    {
      margin: { top: close && projected > maxUsed * 0.85 ? 44 : 26, right: 12 },
      clip: false,
      marks: [
        decorative(ruleY([100], { stroke: ceilingColor, strokeDasharray: "5 4" })),
        lineY(history, { x: "time", y: "used", color: () => usage }),
        lineY(forecast, { x: "time", y: "used", color: () => projection }),
        dot(crossing === undefined ? [] : [{ time: crossing, used: 100 }], {
          x: "time",
          y: "used",
          color: () => ceiling,
          r: 6,
          stroke: ceilingColor,
          strokeWidth: 2,
          fill: chartColor("bg"),
        }),
        dot([current], { x: "time", y: "used", color: () => usage, r: 4 }),
        dot(endpoint ? [endpoint] : [], { x: "time", y: "used", color: () => projection, r: 4 }),
        decorative(
          text(labels, {
            x: "time",
            y: "used",
            text: "label",
            dx: (annotation) => annotation.dx,
            dy: (annotation) => annotation.offset,
            anchor: (annotation) => annotation.anchor,
            fill: (annotation) => annotation.fill,
            fontWeight: 600,
          }),
        ),
      ],
      scales: {
        x: { scale: scaleLinear().domain([start, end]), axis: { ticks: { format: tick } } },
        y: {
          scale: scaleLinear().domain([0, maxUsed]),
          grid: true,
          axis: { ticks: { format: (value: number) => `${Math.round(value)}%` } },
        },
      },
      color: { domain: [usage, projection, ceiling], range: [actualColor, forecastColor, ceilingColor] },
    },
    { keyboard: true, focus: focusGroupX, tooltip: { use: tooltip } },
  );
  return (
    <Stack gap="0" minW="0">
      <HStack gap="xs" justify="space-between" flexWrap="wrap" textStyle="label/XS">
        <Text fontWeight="medium">{label}</Text>
        <HStack color="fg.muted" gap="sm" flexWrap="wrap">
          {crossingLabel && <Text>{crossingLabel}</Text>}
          {resetLabel && <Text>{resetLabel}</Text>}
        </HStack>
      </HStack>
      <Chart
        definition={definition}
        height="3xs"
        ariaLabel={[
          t("chart.history", "{{provider}} {{label}} quota history, percentage used", { provider, label }),
          leftLabel,
          resetLabel,
          projectedLabel,
          crossingLabel,
        ]
          .filter(Boolean)
          .join(", ")}
        renderTooltipBody={({ primaryPoint }) => {
          const point = primaryPoint?.datum as Point | undefined;
          return (
            point && (
              <Stack gap="xs">
                <Text>{new Date(point.time).toLocaleString()}</Text>
                <Text>
                  {primaryPoint?.groupLabel ?? usage}:{" "}
                  {t("chart.used", "{{percent}}% used", { percent: formatProjection(point.used) })}
                </Text>
              </Stack>
            )
          );
        }}
      />
    </Stack>
  );
};
