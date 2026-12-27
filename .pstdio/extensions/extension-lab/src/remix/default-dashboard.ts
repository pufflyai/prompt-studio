import type { DashboardDefinition } from "@pstdio/ui/dashboard-renderer";

/** What people see before they edit. Each widget names one of the sources in `dashboard-sources.tsx`. */
export const defaultDashboard: DashboardDefinition = {
  mode: "vertical",
  widgets: [
    { id: "progress", title: "Complete", kind: "metric", source: "progress", layout: { x: 0, y: 0, w: 4, h: 3 } },
    { id: "remaining", title: "Points left", kind: "metric", source: "burndown", layout: { x: 4, y: 0, w: 4, h: 3 } },
    { id: "ship", title: "Ships in", kind: "metric", source: "ship", layout: { x: 8, y: 0, w: 4, h: 3 } },
    // Bars start at zero, so their height tells how much is left. A line would start at its lowest point.
    { id: "burndown", title: "Burndown", kind: "bar", source: "burndown", layout: { x: 0, y: 3, w: 8, h: 7 } },
    {
      id: "status",
      title: "Issues by status",
      kind: "ring",
      source: "status",
      seriesColors: { Backlog: "gray", "In progress": "purple", "In review": "blue", Done: "green" },
      layout: { x: 8, y: 3, w: 4, h: 7 },
    },
    {
      id: "load",
      title: "Open points by person",
      kind: "bar",
      source: "load",
      seriesColors: { "group:In review": "blue", "group:In progress": "purple", "group:Backlog": "gray" },
      layout: { x: 0, y: 10, w: 4, h: 9 },
    },
    { id: "risk", title: "At risk", kind: "table", source: "risk", layout: { x: 4, y: 10, w: 8, h: 9 } },
    {
      id: "schedule",
      title: "Next milestone",
      kind: "custom",
      source: "schedule",
      layout: { x: 0, y: 19, w: 12, h: 12 },
    },
  ],
};
