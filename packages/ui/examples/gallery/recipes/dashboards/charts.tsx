import { Stack, Text } from "@chakra-ui/react";
import { barY, defineChart, dot, lineY } from "@tanstack/charts";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { Chart } from "@/components/charts/chart";
import { GanttChart } from "@/components/charts/gantt-chart";
import { DataTableStatChart } from "@/components/data-table/data-table-stat-chart";
import { chartGeometry } from "@/theme/primitives/chart";
import { createExamples } from "../../create-examples";
import { GanttDemo } from "../../gallery/foundations/visualizations/gantt-demo";

const values = [
  { day: "Mon", count: 8 },
  { day: "Tue", count: 12 },
  { day: "Wed", count: 5 },
];

const meta = {
  fullscreen: true,
};
export const BarsAndLines = () => (
  <Stack gap="md" w="full" maxW="4xl">
    <Text textStyle="label/S/medium">Weekly activity</Text>
    <Chart
      ariaLabel="Tickets completed per day"
      height="xs"
      definition={defineChart(
        {
          marks: [barY(values, { radius: { end: chartGeometry.barRadius }, x: "day", y: "count" })],
          scales: { x: { scale: scaleBand }, y: { scale: scaleLinear, grid: true } },
        },
        { tooltip: { use: tooltip } },
      )}
    />
    <Chart
      ariaLabel="Activity trend"
      height="xs"
      definition={defineChart(
        {
          marks: [lineY(values, { x: "day", y: "count" }), dot(values, { x: "day", y: "count" })],
          scales: { x: { scale: scaleBand }, y: { scale: scaleLinear, grid: true } },
        },
        { tooltip: { use: tooltip } },
      )}
    />
  </Stack>
);
export const GanttDependencies = () => <GanttDemo />;
export const Statistics = () => (
  <Stack w="md" gap="md">
    {[25, 75].map((value) => (
      <DataTableStatChart
        key={value}
        data={[{ value }]}
        dataKey="value"
        color="vis.categorical.1"
        height="24px"
        ariaLabel={`${value}% share`}
        layout="vertical"
        domain={[0, 100]}
        tooltipLabel={() => "Share"}
        tooltipValue={(value) => `${value}%`}
        tooltipSeriesLabel="Value"
      />
    ))}
  </Stack>
);
export const EmptySchedule = () => <GanttChart tasks={[]} ariaLabel="Empty project schedule" />;

export const ChartsExamples = createExamples(meta, { BarsAndLines, GanttDependencies, Statistics, EmptySchedule });
