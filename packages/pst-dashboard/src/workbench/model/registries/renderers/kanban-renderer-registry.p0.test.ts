import { describe, expect, test } from "bun:test";
import { createKanbanRendererRegistry } from "./kanban-renderer-registry";
import { createWorkbenchRendererRegistry } from "./renderer-registry";

const createRegistry = () => {
  const rendererRegistry = createWorkbenchRendererRegistry();
  const data = createKanbanRendererRegistry({ rendererRegistry });
  return { rendererRegistry, data };
};

describe("createKanbanRendererRegistry", () => {
  test("unregisters the kanban renderer and its auto-registered widget renderer together", () => {
    const { rendererRegistry, data } = createRegistry();

    const disposable = data.registerKanbanRenderer({
      id: "tickets",
      title: "Tickets",
      attributes: [],
      executeQuery: () => [],
    });

    expect(rendererRegistry.getRenderer("tickets")).toBeDefined();
    disposable.dispose();
    expect(rendererRegistry.getRenderer("tickets")).toBeUndefined();
    expect(data.getKanbanRenderer("tickets")).toBeUndefined();
  });

  test("throws when registering a kanban renderer with a duplicate id", () => {
    const { data } = createRegistry();

    data.registerKanbanRenderer({ id: "tickets", title: "Tickets", attributes: [], executeQuery: () => [] });

    expect(() =>
      data.registerKanbanRenderer({ id: "tickets", title: "Tickets", attributes: [], executeQuery: () => [] }),
    ).toThrow("Kanban renderer already registered: tickets");
  });

  test("returns registered kanban renderers sorted by priority", () => {
    const { data } = createRegistry();

    data.registerKanbanRenderer({ id: "low", title: "Low", attributes: [], executeQuery: () => [] }, { priority: 10 });
    data.registerKanbanRenderer(
      { id: "high", title: "High", attributes: [], executeQuery: () => [] },
      { priority: 100 },
    );

    expect(data.listKanbanRenderers().map((r) => r.id)).toEqual(["high", "low"]);
  });

  test("notifies kanban renderer refresh listeners", () => {
    const { data } = createRegistry();
    const refreshed: string[] = [];
    data.registerKanbanRenderer({ id: "tickets", title: "Tickets", attributes: [], executeQuery: () => [] });
    data.onDidRefreshKanbanRenderer((event) => refreshed.push(event.kanbanRendererId));

    data.refreshKanbanRenderer("tickets");

    expect(refreshed).toEqual(["tickets"]);
  });
});
