import { describe, expect, test } from "bun:test";
import type { WorkbenchPanelInstance } from "../../model";
import { resolveKanbanRendererStorageKey } from "./kanban-view-storage";

const ticketPlacement = (projectId: string): WorkbenchPanelInstance => ({
  instanceId: "pstdio-planner.tickets",
  panelId: "pstdio-planner.tickets",
  closable: false,
  resource: {
    type: "dashboard-view",
    id: "pstdio-planner.tickets",
    metadata: { favoriteScope: { scope: "project", projectId } },
  },
});
describe("resolveKanbanRendererStorageKey", () => {
  test("uses canonical resource ownership before metadata", () => {
    const placement = ticketPlacement("unrelated-project");
    placement.resource = { ...placement.resource!, projectId: "canonical-project" };
    expect(resolveKanbanRendererStorageKey("tickets", placement)).toEndWith(":project:canonical-project");
  });
  test("separates persisted board state for project-scoped resources", () => {
    const firstProjectKey = resolveKanbanRendererStorageKey("pstdio-planner.tickets", ticketPlacement("project-1"));
    const secondProjectKey = resolveKanbanRendererStorageKey("pstdio-planner.tickets", ticketPlacement("project-2"));
    expect(firstProjectKey).not.toBe(secondProjectKey);
  });
  test("separates a placement-free panel using the workbench project scope", () => {
    const placement = {
      instanceId: "pstdio-planner.tickets",
      panelId: "pstdio-planner.tickets",
      closable: false,
    } satisfies WorkbenchPanelInstance;
    const firstProjectKey = resolveKanbanRendererStorageKey("pstdio-planner.tickets", placement, "project-1");
    const secondProjectKey = resolveKanbanRendererStorageKey("pstdio-planner.tickets", placement, "project-2");
    expect(firstProjectKey).not.toBe(secondProjectKey);
  });
});

test("a resource list and a board retain separate unsaved display state across migration", () => {
  const placement = ticketPlacement("project");
  expect(resolveKanbanRendererStorageKey("tasks", placement, undefined, "resourceList")).not.toBe(
    resolveKanbanRendererStorageKey("tasks", placement),
  );
});
