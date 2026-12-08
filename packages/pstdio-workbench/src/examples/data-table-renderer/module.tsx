import type { WorkbenchModuleContribution } from "pstdio-dashboard/workbench-source/model/index.ts";
import { WorkbenchIcon } from "pstdio-dashboard/workbench-source/public/react.ts";

const rendererId = "data-table-renderer.story.health";
const themeColor = (light: string, dark: string) => ({ light, dark });
const healthStatus = (score: number) => {
  if (score >= 80) return "healthy";
  return score >= 55 ? "degraded" : "critical";
};
const rows = Array.from({ length: 24 }, (_, index) => {
  const score = 35 + ((index * 17) % 66);
  const status = healthStatus(score);
  return {
    id: `service-${index + 1}`,
    values: {
      service: `Service ${index + 1}`,
      status,
      score,
      latency: 40 + ((index * 37) % 460),
      details: { region: index % 2 === 0 ? "eu-north" : "us-east", replicas: 2 + (index % 4) },
    },
  };
});
export const createDataTableRendererStoryModule = (empty = false): WorkbenchModuleContribution => ({
  id: "data-table-renderer.story",
  activate(ctx) {
    ctx.views.registerView({
      id: rendererId,
      title: "Service health",
      body: {
        kind: "dataTable",
        toolbarActions: [
          {
            id: "run",
            label: "Run experiment",
            icon: "Play",
            presentation: "primary",
            params: { name: { type: "text", required: true, label: "Name" } },
            submitLabel: "Start",
            run: async () => {
              ctx.notifications.show({ title: "Experiment started", level: "info" });
            },
          },
        ],
        initialPageSize: 10,
        pageSizeOptions: [5, 10, 20],
        selectionMode: "multiple",
        columns: [
          { id: "service", label: "Service", icon: <WorkbenchIcon name="Server" size={14} /> },
          {
            id: "status",
            label: "Status",
            stat: { type: "top-values", limit: 3 },
            renderer: {
              type: "categorical-color",
              categories: [
                { value: "healthy", color: themeColor("green.100", "green.900") },
                { value: "degraded", color: themeColor("orange.100", "orange.900") },
                { value: "critical", color: themeColor("red.100", "red.900") },
              ],
            },
          },
          {
            id: "score",
            label: "Health",
            description: "Composite service health score",
            stat: { type: "histogram", bins: 8 },
            renderer: {
              type: "color-scale",
              stops: [
                { value: 0, color: themeColor("red.300", "red.700") },
                { value: 60, color: themeColor("orange.300", "orange.700") },
                { value: 100, color: themeColor("green.300", "green.700") },
              ],
            },
          },
          { id: "latency", label: "Latency (ms)", stat: { type: "unique" } },
          { id: "details", label: "Details", renderer: { type: "json" } },
        ],
        executeQuery: () => ({ rows: empty ? [] : rows }),
        onRowActivate: (row) => {
          ctx.notifications.show({ title: `Opened ${row.values.service}`, level: "info" });
        },
        selectionActions: [
          {
            id: "restart",
            label: "Restart selected",
            icon: <WorkbenchIcon name="RotateCcw" size={16} />,
            run: (selectedRows) => {
              ctx.notifications.show({ title: `Restarting ${selectedRows.length} services`, level: "info" });
            },
          },
        ],
        rowActions: [
          {
            id: "inspect",
            label: "Inspect service",
            icon: <WorkbenchIcon name="Search" size={16} />,
            run: (row) => {
              ctx.notifications.show({ title: `Inspecting ${row.values.service}`, level: "info" });
            },
          },
        ],
      },
    });
    ctx.shellPlacements.registerPlacement({
      id: rendererId,
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: rendererId,
        },
      },
      region: "main",
    });
  },
});
