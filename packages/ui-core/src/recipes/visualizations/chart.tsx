import type { ChartBuildContext, ChartValue } from "@tanstack/charts";
import { Chart as TanStackChart, type ChartProps as TanStackChartProps } from "@tanstack/charts/react/tooltip";
import { chartAlerts, chartCategorical, chartDiverging, chartSequential } from "./palettes";

const modes = (light: string, dark: string) => `light-dark(${light}, ${dark})`;
const steps = ["low-3", "low-2", "low-1", "default", "high-1", "high-2", "high-3"];
const semanticColors = {
  "vis.axis": "var(--ui-muted-foreground)",
  "vis.text.primary": "var(--ui-foreground)",
  "vis.text.secondary": "var(--ui-muted-foreground)",
  "vis.grid": "var(--pstdio-border-subtle)",
  ...Object.fromEntries(
    chartCategorical.light.map((light, index) => [
      `vis.categorical.${index + 1}`,
      modes(light, chartCategorical.dark[index]),
    ]),
  ),
  ...Object.fromEntries(
    Object.entries(chartSequential).flatMap(([name, values]) =>
      steps.map((step, index) => [
        `vis.sequential.${name}.${step}`,
        modes(values[index], values[values.length - index - 1]),
      ]),
    ),
  ),
  ...Object.fromEntries(
    Object.entries(chartDiverging).flatMap(([name, values]) =>
      values.map((value, index) => [`vis.diverging.${name}.${index + 1}`, value]),
    ),
  ),
  ...Object.fromEntries(
    ["danger", "seriousWarning", "warning", "success"].map((name, index) => [
      `vis.alert.${name}`,
      modes(chartAlerts.light[index], chartAlerts.dark[index]),
    ]),
  ),
};
const aliases: Record<string, string> = { bg: "var(--ui-background)", "fg.accent": "var(--ui-primary)" };
export const chartColor = (token: string) =>
  aliases[token] ??
  `var(--pstdio-${token.replaceAll(".", "-")}, ${semanticColors[token as keyof typeof semanticColors] ?? "currentColor"})`;
export const chartPalette = chartCategorical.light.map((_, index) => chartColor(`vis.categorical.${index + 1}`));
export const chartGeometry = { barRadius: 2, horizontalBar: { radius: 4, maxThickness: 26, inset: 3 } };
const theme = {
  foreground: chartColor("vis.axis"),
  muted: chartColor("vis.text.secondary"),
  grid: chartColor("vis.grid"),
  background: chartColor("bg"),
  palette: chartPalette,
};

export type ChartProps<T, X extends ChartValue = ChartValue, Y extends ChartValue = ChartValue> = Omit<
  TanStackChartProps<T, X, Y>,
  "height"
> & { height?: string | number };

export function Chart<T, X extends ChartValue = ChartValue, Y extends ChartValue = ChartValue>({
  definition,
  height = "100%",
  style,
  renderTooltipBody,
  ...rest
}: ChartProps<T, X, Y>) {
  const themed =
    "chart" in definition
      ? {
          ...definition,
          chart: (context: ChartBuildContext) => {
            const spec = definition.chart(context);
            return { ...spec, theme: { ...theme, ...spec.theme } };
          },
        }
      : { ...definition, theme: { ...theme, ...definition.theme } };
  return (
    <div className="pstdio-chart" data-pstdio-chart style={{ height: height === "full" ? "100%" : height }}>
      <TanStackChart
        {...rest}
        definition={themed}
        style={{ height: "100%", ...style }}
        renderTooltipBody={
          renderTooltipBody
            ? (context) => (
                <div className="pstdio-chart-tooltip" data-chart-tooltip>
                  {renderTooltipBody(context)}
                </div>
              )
            : undefined
        }
      />
    </div>
  );
}
