import { Chart } from "@pstdio/ui-core/visualizations";
import { colorLegend, defineChart } from "@tanstack/charts";
import { pie, polar, radialArc } from "@tanstack/charts/polar";
import { tooltip } from "@tanstack/charts/tooltip";
import { portal } from "@tanstack/charts/tooltip/portal";
import { isRingSlice, widgetColorRange } from "./dashboard-colors";
import { type DashboardSeriesPoint, type DashboardWidget, widgetLabel } from "./dashboard-types";

const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 17 });
const percent = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 1 });

export function DashboardRingChart(props: { widget: DashboardWidget; series?: DashboardSeriesPoint[] }) {
  const { widget, series = [] } = props;
  const totals = new Map<string, number>();
  for (const point of series) {
    if (isRingSlice(point)) {
      totals.set(point.label, (totals.get(point.label) ?? 0) + point.value);
    }
  }
  const values = Array.from(totals, ([label, value]) => ({ label, value }));
  if (!values.length) return <p className="pstdio-widget-empty">No ring chart data</p>;
  const slices = pie(values, { value: "value" });
  const domain = [...totals.keys()].sort();
  const arcs = radialArc(slices, { innerRadius: ({ radius }) => radius * 0.6, color: "label", key: "label" });
  return (
    <Chart
      ariaLabel={widgetLabel(widget)}
      definition={defineChart(
        {
          marks: [polar({ radiusRatio: 0.8, marks: [arcs], scales: { angle: null, radius: null } })],
          scales: { x: null, y: null },
          color: { domain, range: widgetColorRange(widget, domain), legend: colorLegend({ placement: "bottom" }) },
        },
        {
          keyboard: true,
          tooltip: {
            use: tooltip,
            portal,
            content: ([point]) => {
              if (!point) return { rows: [] };
              return {
                title: point.datum.label,
                rows: [
                  { label: "Value", value: number.format(point.datum.value), color: point.color },
                  { label: "Share", value: percent.format(point.datum.fraction) },
                ],
              };
            },
          },
        },
      )}
    />
  );
}
