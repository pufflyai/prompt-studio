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

// Reserve room for the axes before placing the balance relative to the plotted line.
const balancePosition = (plot: {
  width: number;
  height: number;
  labelWidth: number;
  elapsed: number;
  used: number;
  maxUsed: number;
  projected?: number;
  crossingFraction?: number;
}) => {
  const { width, height, labelWidth, elapsed, used, maxUsed, projected, crossingFraction } = plot;
  if (elapsed * width >= labelWidth) return { used, anchor: "end", dx: 0, offset: -15 } as const;

  // Early readings need the space on the right. Near zero, lift the label
  // above the forecast segment. Otherwise place it below and clear of the ring.
  const room = (used * height) / maxUsed;
  if (projected === undefined || room < 10) {
    const rise = ((projected ?? 0) * labelWidth) / width;
    return { used: used + rise, anchor: "start", dx: 0, offset: -15 } as const;
  }
  const ringX = (crossingFraction ?? Infinity) * width;
  const nearRing = ringX < labelWidth + 12 && ((100 - used) * height) / maxUsed < 14;
  return { used, anchor: "start", dx: nearRing ? ringX + 12 : 10, offset: Math.min(16, room - 7) } as const;
};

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
  const forecastColor = chartColor("vis.alert.warning");
  const ceilingColor = chartColor("vis.axis");
  const projectedLabel = endpoint
    ? t("details.projected", "{{percent}}% projected use", { percent: formatProjection(projected) })
    : undefined;
  const crossingLabel =
    crossing === undefined ? undefined : t("chart.crossing", "Limit at {{time}}", { time: tick(crossing) });
  // Stagger close labels above the line so a steep last observation cannot cross the balance.
  const close = endpoint && projected - current.used < maxUsed * 0.18;
  const top = close && projected > maxUsed * 0.85 ? 44 : 26;
  const definition = defineChart(
    ({ width, height }) => {
      const plotHeight = Math.max(1, height - top - 32);
      const aboveLine = (used: number, offset: number) => {
        // A balance placed below a steep forecast must stay on that side of the line.
        if (offset >= 0) return offset;
        const distance = ((100 - used) * plotHeight) / maxUsed;
        return Math.abs(distance + offset) < 11 ? -distance - 11 : offset;
      };
      const position = balancePosition({
        width: Math.max(1, width - 70),
        height: plotHeight,
        labelWidth: leftLabel.length * 7,
        elapsed: (current.time - start) / (end - start),
        used: current.used,
        maxUsed,
        projected: endpoint?.used,
        crossingFraction: crossing === undefined ? undefined : (crossing - current.time) / (end - start),
      });
      const balanceOffset = aboveLine(position.used, position.offset);
      const separation = ((projected - position.used) * plotHeight) / maxUsed;
      const projectedOffset = Math.min(-15, balanceOffset + separation - 19);
      const labels = [
        {
          time: current.time,
          ...position,
          offset: balanceOffset,
          label: leftLabel,
          fill: actualColor,
        },
        {
          time: end,
          used: projected,
          label: projectedLabel,
          anchor: "end",
          dx: 0,
          offset: aboveLine(projected, projectedOffset),
          fill: chartColor("vis.text.primary"),
        },
      ] as const;
      return {
        margin: { top, right: 12 },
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
      };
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
