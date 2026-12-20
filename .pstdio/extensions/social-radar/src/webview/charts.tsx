import { Box, HStack, Text } from "@chakra-ui/react";
import { Chart, chartColor, chartPalette } from "@pstdio/ui/charts";
import { barX, barY, defineChart, stack } from "@tanstack/charts";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import type { Sentiment } from "../schemas";

const countColor = chartPalette[0];
export const sentimentTokens: Record<Sentiment, string> = {
  negative: "vis.alert.danger",
  neutral: "gray.emphasized",
  positive: "vis.alert.success",
};
const sentimentLabels: Record<Sentiment, string> = { negative: "Negative", neutral: "Neutral", positive: "Positive" };

interface DailyBarsProps {
  days: { day: string; count: number }[];
  label: string;
}
export const DailyBars = (props: DailyBarsProps) => {
  const { days, label } = props;
  const definition = defineChart(
    {
      marks: [barY(days, { x: "day", y: "count", fill: countColor, radius: { end: 2 } })],
      scales: {
        x: {
          scale: scaleBand<string>()
            .domain(days.map(({ day }) => day))
            .padding(0.2),
          axis: { ticks: { format: (value: string) => String(Number(value.slice(8))) } },
        },
        y: { scale: scaleLinear, nice: true, axis: false },
      },
    },
    {
      tooltip: {
        use: tooltip,
        content: ([{ datum }]) => ({
          title: datum.day,
          rows: [{ label: label, value: datum.count.toLocaleString() }],
        }),
      },
    },
  );
  return (
    <Box flex="1" minH="0" overflow="hidden">
      <Chart definition={definition} ariaLabel={label} />
    </Box>
  );
};

interface RankedBarsProps {
  rows: { label: string; count: number }[];
  label: string;
  // Fixed rows suit a scrolling column; omit to fill the parent's height.
  fixedHeight?: boolean;
}
export const RankedBars = (props: RankedBarsProps) => {
  const { rows, label, fixedHeight = false } = props;
  const height = fixedHeight ? Math.max(rows.length * 24, 48) : undefined;
  const definition = defineChart(
    {
      marks: [barX(rows, { x: "count", y: "label", fill: countColor, maxThickness: 10, radius: { end: 2 } })],
      scales: {
        x: { scale: scaleLinear, nice: true, axis: false },
        y: {
          scale: scaleBand<string>()
            .domain(rows.map((row) => row.label))
            .padding(0.3),
        },
      },
    },
    {
      tooltip: {
        use: tooltip,
        content: ([{ datum }]) => ({
          title: datum.label,
          rows: [{ label: label, value: datum.count.toLocaleString() }],
        }),
      },
    },
  );
  return (
    <Box flex={fixedHeight ? "none" : "1"} minH="0" overflow="hidden">
      <Chart definition={definition} height={height} ariaLabel={label} />
    </Box>
  );
};

interface SentimentBarProps {
  counts: Record<Sentiment, number>;
  label: string;
}
export const SentimentBar = (props: SentimentBarProps) => {
  const { counts, label } = props;
  const total = counts.negative + counts.neutral + counts.positive;
  const rows = (["negative", "neutral", "positive"] as const).map((sentiment) => ({
    sentiment,
    row: label,
    count: counts[sentiment],
  }));
  const definition = defineChart(
    {
      marks: [
        barX(
          rows.filter(({ count }) => count > 0),
          {
            x: "count",
            y: "row",
            z: "sentiment",
            fill: (row) => chartColor(sentimentTokens[row.sentiment]),
            layout: stack({ order: rows.map(({ sentiment }) => sentiment) }),
            radius: { end: 2, stack: "outer" },
          },
        ),
      ],
      scales: {
        x: { scale: scaleLinear().domain([0, Math.max(1, total)]), axis: false },
        y: { scale: scaleBand<string>().domain([label]).padding(0), axis: false },
      },
    },
    {
      tooltip: {
        use: tooltip,
        content: ([{ datum }]) => ({
          title: datum.row,
          rows: [{ label: sentimentLabels[datum.sentiment], value: datum.count.toLocaleString() }],
        }),
      },
    },
  );
  return (
    <Box>
      <Chart definition={definition} height={12} ariaLabel={label} />
      <HStack gap="md" mt="xs">
        {rows.map((row) => (
          <HStack key={row.sentiment} gap="2xs">
            <Box boxSize="2" borderRadius="2xs" bg={sentimentTokens[row.sentiment]} />
            <Text textStyle="label/XS" color="fg.muted">
              {sentimentLabels[row.sentiment]} {row.count}
            </Text>
          </HStack>
        ))}
      </HStack>
    </Box>
  );
};
