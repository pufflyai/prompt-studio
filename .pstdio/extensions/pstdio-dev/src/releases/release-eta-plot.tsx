import { Text } from "@chakra-ui/react";
import { EmptyState } from "@pstdio/ui";
import { chartColor } from "@pstdio/ui/charts";
import { defineChart, dot, lineY, text } from "@tanstack/charts";
import { decorative } from "@tanstack/charts/mark/decorative";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { HealthChartFrame, HealthPlot, useHealthChartAppearance } from "./health-chart-style";
import { formatDuration } from "./health-charts";
import {
  AGENTIC_HOURS_PER_FAILURE,
  blockerLabel,
  type EtaGrouping,
  etaSeries,
  FALLBACK_HOURS_PER_FAILURE,
  formatEtaKey,
  formatHours,
  repairLabel,
} from "./release-eta";
import { TEST_CATEGORIES } from "./test-counts";
import type { ReleaseHealth } from "./types";

const labelOf = (id: string) => TEST_CATEGORIES.find((category) => category.id === id)?.label ?? id;
export const RELEASE_ETA_DESCRIPTION =
  "Latest blocking jobs per period, UTC. Extra dots show earlier peaks. Test repair estimates exclude setup, review, CI and publication.";

interface ReleaseEtaPlotProps {
  runs: ReleaseHealth[];
  grouping: EtaGrouping;
  onChoose: (id: number) => void;
}

export const ReleaseEtaPlot = ({ runs, grouping, onChoose }: ReleaseEtaPlotProps) => {
  const appearance = useHealthChartAppearance();
  const points = etaSeries(runs, grouping);
  const latest = points.at(-1)?.latest;
  if (!latest) return <EmptyState title="No production checks in this range" />;

  const stroke = appearance.color ?? chartColor("vis.categorical.4");
  const rows = points.flatMap((point) =>
    point.latest.blocking === undefined ? [] : [{ key: point.key, count: point.latest.blocking, point }],
  );
  const peaks = points.flatMap((point) =>
    point.peak !== point.latest && point.peak.blocking !== undefined
      ? [{ key: point.key, count: point.peak.blocking, point }]
      : [],
  );
  const latestLabel = blockerLabel(latest);
  const last = rows.filter((row) => row.point.latest === latest);
  const counts = scaleLinear()
    .domain([0, Math.max(1, ...points.map((point) => point.peak.blocking ?? 0))])
    .nice();
  const definition = defineChart({
    marks: [
      lineY(points, { x: "key", y: (point) => point.latest.blocking, stroke, strokeWidth: 2 }),
      dot(rows, { x: "key", y: "count", fill: stroke, r: 3 }),
      dot(peaks, { x: "key", y: "count", fill: stroke, r: 2 }),
      decorative(
        text(last, {
          x: "key",
          y: "count",
          text: () => String(latest.blocking),
          dy: -11,
          fill: chartColor("vis.text.primary"),
          fontSize: 12,
          fontWeight: 600,
        }),
      ),
    ],
    scales: {
      x: {
        scale: scaleBand<string>()
          .domain(points.map((point) => point.key))
          .padding(0.2),
        axis: {
          ticks: { format: (key: string) => formatEtaKey(key, grouping) },
          tickLabels: { thin: { priority: "ends" as const } },
        },
      },
      y: {
        scale: counts,
        grid: true,
        axis: {
          ticks: {
            values: counts.ticks(5).filter(Number.isInteger),
            format: (value: number) => value.toLocaleString(),
          },
        },
      },
    },
    focus: "group-x",
    tooltip: {
      use: tooltip,
      anchor: "group-center",
      content: (items) => {
        const point = points.find((entry) => entry.key === items[0]!.xValue)!;
        const eta = point.latest;
        return {
          title: formatEtaKey(point.key, grouping),
          rows: [
            { label: "Latest", value: blockerLabel(eta), color: stroke },
            ...(point.peak !== eta
              ? [{ label: "Earlier peak", value: `${blockerLabel(point.peak)} · run ${point.peak.run.id}` }]
              : []),
            { label: "Estimated test repairs", value: repairLabel(eta) },
            ...(eta.withoutFailures
              ? [{ label: "Jobs without a reported test failure", value: String(eta.withoutFailures) }]
              : []),
            ...(eta.run.runDurationSeconds
              ? [{ label: "Actual CI time", value: formatDuration(eta.run.runDurationSeconds) }]
              : []),
            ...eta.breakdown.map(({ category, failed, hours: categoryHours }) => ({
              label: labelOf(category),
              value: `${failed.toLocaleString()} × ${formatHours(AGENTIC_HOURS_PER_FAILURE[category])} = ${formatHours(categoryHours)}`,
            })),
            ...(eta.estimated
              ? [{ label: "Estimate", value: `${formatHours(FALLBACK_HOURS_PER_FAILURE)} per failure (no categories)` }]
              : []),
            { label: "Run", value: `${eta.run.id} · ${eta.run.sha.slice(0, 7)}` },
            ...(point.runs > 1 ? [{ label: "Runs in period", value: `${point.runs} (latest shown)` }] : []),
          ],
        };
      },
    },
  });

  return (
    <HealthChartFrame>
      <Text textStyle="label/S/regular" color="fg.muted">
        {latestLabel} · Test repair estimate · {repairLabel(latest)}
        {latest.run.runDurationSeconds ? ` · CI took ${formatDuration(latest.run.runDurationSeconds)}` : ""}
        {latest.run.published ? " · Published" : ""}
      </Text>
      {rows.length || peaks.length ? (
        <HealthPlot
          definition={definition}
          ariaLabel={`Release blockers by ${grouping}, UTC`}
          ariaDescription={`Latest result · ${latestLabel}. Estimated test repairs · ${repairLabel(latest)}.`}
          onFocusChange={(focused) => {
            const point = points.find((entry) => entry.key === String(focused?.xValue));
            if (point) onChoose(point.latest.run.id);
          }}
        />
      ) : (
        <EmptyState title="Waiting for job results" />
      )}
    </HealthChartFrame>
  );
};
