import { Box, chakra, Flex, Grid, Stack, Text } from "@chakra-ui/react";
import { Chart, chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY } from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { useState } from "react";
import type { MonitoringClient, MonitoringSummary } from "./workspace-monitoring-client";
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

type Bucket = Awaited<ReturnType<MonitoringClient["commands"]["deployed.monitoring-summary"]>>["buckets"][number];

export function CostChart({ buckets, locale, t }: { buckets: Bucket[]; locale: string; t: Translate }) {
  const [index, setIndex] = useState(buckets.length - 1);
  const bucket = buckets[index];
  const format = monitoringFormat(locale, t);
  const max = Math.max(0.01, ...buckets.map(({ costUsd }) => costUsd ?? 0));
  const coverage = (runtime: number) =>
    runtime > 0
      ? t("cloud-workspaces.monitoring-missing-rates", "{{runtime}} without a rate", { runtime: format.hours(runtime) })
      : "";

  return (
    <Stack gap="xs">
      <Grid templateColumns={`repeat(${buckets.length}, minmax(0, 1fr))`} gap="xs" h="3xs" borderBottomWidth="1px">
        {buckets.map(({ from, costUsd, unpricedRuntimeMs }, index) => (
          <chakra.button
            key={from}
            type="button"
            h="full"
            display="flex"
            alignItems="end"
            aria-label={[`${format.date.format(from)} · ${format.money(costUsd)}`, coverage(unpricedRuntimeMs)]
              .filter(Boolean)
              .join(" · ")}
            onFocus={() => setIndex(index)}
            onPointerEnter={() => setIndex(index)}
            onClick={() => setIndex(index)}
          >
            <Box
              w="full"
              h={`${((costUsd ?? 0) / max) * 100}%`}
              minH="1"
              roundedTop="xs"
              bg={unpricedRuntimeMs > 0 ? "fg.muted" : "vis.categorical.2"}
            />
          </chakra.button>
        ))}
      </Grid>
      <Flex justify="space-between" gap="xs" color="fg.muted" textStyle="label/XS/regular">
        <Text>{format.date.format(buckets[0].from)}</Text>
        <Text>{format.date.format(buckets.at(-1)?.to)}</Text>
      </Flex>
      <Text aria-live="polite" textStyle="label/S/regular" color="fg.muted">
        {[
          format.date.formatRange(bucket.from, bucket.to),
          format.money(bucket.costUsd),
          coverage(bucket.unpricedRuntimeMs),
        ]
          .filter(Boolean)
          .join(" · ")}
      </Text>
    </Stack>
  );
}
