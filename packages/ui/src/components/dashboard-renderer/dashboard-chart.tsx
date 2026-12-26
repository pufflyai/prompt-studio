import { Box, VisuallyHidden } from "@chakra-ui/react";
import {
  barY,
  type ChartTooltipAnchor,
  type ChartTooltipRow,
  colorLegend,
  colorLegendItems,
  defineChart,
  lineY,
  stack,
} from "@tanstack/charts";
import { focusGroupX } from "@tanstack/charts/focus";
import { scaleBand } from "@tanstack/charts/scales/band";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { tooltip } from "@tanstack/charts/tooltip";
import { portal } from "@tanstack/charts/tooltip/portal";
import { useRef } from "react";
import { Chart, chartColor } from "@/components/charts/chart";
import { chartGeometry } from "@/theme/primitives/chart";
import { barColorGroups, dashboardGroupKey, resolveWidgetColor, widgetColorRange } from "./dashboard-colors";
import { type DashboardDataSource, type DashboardWidget, widgetLabel } from "./dashboard-types";

export function DashboardChart(props: { widget: DashboardWidget; source: DashboardDataSource; sparkline?: boolean }) {
  const { widget, source, sparkline } = props;
  const container = useRef<HTMLDivElement>(null);
  const sourceLabel = source.name;
  const number = new Intl.NumberFormat("en-US");
  const anchor: ChartTooltipAnchor = sparkline
    ? (_, { surface }) => {
        const bounds = container.current?.getBoundingClientRect();
        const card = container.current?.closest("[data-dashboard-widget-body]")?.getBoundingClientRect();
        if (!bounds || !card || !bounds.height) return { x: surface.width / 2, y: surface.height };
        return { x: surface.width / 2, y: ((card.bottom - bounds.top) / bounds.height) * surface.height };
      }
    : "point";
  const series = source.series ?? [];
  const points = Array.from(new Set(series.map((point) => point.label)), (label) => ({
    label,
    value: series.filter((point) => point.label === label).reduce((sum, point) => sum + point.value, 0),
  }));
  const groups = widget.kind === "bar" && !sparkline ? barColorGroups(series) : undefined;
  const stacked = groups && groups.keys.length > 0;
  const color = resolveWidgetColor(widget.color) ?? chartColor("vis.categorical.1");
  const mark = stacked
    ? barY(series, {
        x: "label",
        y: "value",
        color: ({ group }) => dashboardGroupKey(group),
        layout: stack(),
        radius: { end: chartGeometry.barRadius },
      })
    : lineY(points, { x: "label", y: "value", stroke: color });
  const marks =
    widget.kind === "bar" && !stacked && !sparkline
      ? [
          barY(points, {
            x: "label",
            y: "value",
            fill: color,
            radius: { end: chartGeometry.barRadius },
          }),
        ]
      : [mark];
  return (
    <Box ref={container} h="full" minH="0">
      {sparkline && (
        <VisuallyHidden as="ul" aria-label={`${widgetLabel(widget)} daily values`}>
          {points.map(({ label, value }) => (
            <li key={label}>
              {label}: {sourceLabel}, {number.format(value)}
            </li>
          ))}
        </VisuallyHidden>
      )}
      <Chart
        ariaLabel={`${widgetLabel(widget)}${sparkline ? " trend" : ""}`}
        definition={defineChart(
          {
            marks,
            guides: !sparkline,
            ...(sparkline ? { margin: 0 } : {}),
            scales: {
              x: { scale: () => scaleBand<string>().paddingInner(widget.kind === "bar" ? 0.3 : 0) },
              y: { scale: scaleLinear, grid: !sparkline },
            },
            ...(stacked
              ? {
                  color: {
                    domain: groups.keys,
                    range: widgetColorRange(widget, groups.keys),
                    legend: colorLegend({
                      placement: "bottom",
                      items: colorLegendItems({ label: { format: (key) => groups.names[String(key)] } }),
                    }),
                  },
                }
              : {}),
          },
          {
            keyboard: !sparkline,
            focus: focusGroupX,
            tooltip: {
              use: tooltip,
              portal,
              anchor,
              placement: sparkline ? "bottom" : "auto",
              sort: "color-domain",
              content: (focused) => {
                const rows: ChartTooltipRow[] = focused.map((point) => ({
                  label: (stacked && groups.names[String(point.group)]) || sourceLabel,
                  value: number.format(point.datum.value),
                  color: point.color,
                }));
                if (stacked)
                  rows.push({
                    label: `Total ${sourceLabel.toLowerCase()}`,
                    value: number.format(focused.reduce((sum, point) => sum + point.datum.value, 0)),
                    active: true,
                  });
                return { title: focused[0]?.datum.label, rows };
              },
            },
          },
        )}
      />
    </Box>
  );
}
