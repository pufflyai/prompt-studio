import { ChartColumn, ChartLine, ChartPie, ChartScatter, Hash, PanelsTopLeft, Table2 } from "lucide-react";
import type { DashboardWidgetKind } from "./dashboard-types";

const icons = {
  metric: Hash,
  line: ChartLine,
  bar: ChartColumn,
  scatter: ChartScatter,
  ring: ChartPie,
  table: Table2,
  custom: PanelsTopLeft,
};

export function WidgetIcon({ kind }: { kind: DashboardWidgetKind }) {
  const Icon = icons[kind];
  return <Icon data-pstdio-icon="base" aria-hidden />;
}
