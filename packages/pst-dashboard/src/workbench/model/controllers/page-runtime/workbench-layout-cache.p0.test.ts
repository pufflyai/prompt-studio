import { expect, test } from "bun:test";
import { createLocalStorageLayoutPersistence } from "../../../persistence/local-storage-layout-persistence";
import { createDefaultWorkbenchLayout } from "../../registries/layout/layout-types";
import { createWorkbenchLayoutCache } from "./workbench-layout-cache";

test("a saved layout keeps its other tabs when the tabs that pages owned are gone", () => {
  const layout = createDefaultWorkbenchLayout();
  const pageTab = {
    widgetId: "page-tab",
    contributionId: "reader",
    placementIdentity: { kind: "page", pageId: "reader", slotId: "files", instanceKey: "one" },
  };
  const chat = { widgetId: "chat", contributionId: "chat" };
  Object.assign(layout.regions.main, { widgets: [pageTab], activeWidgetId: "page-tab" });
  Object.assign(layout.regions.side, { widgets: [pageTab, chat], activeWidgetId: "page-tab" });
  const values = new Map([["saved:layout:project", JSON.stringify({ version: 5, layout })]]);
  const persistence = createLocalStorageLayoutPersistence({
    namespace: "saved",
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => void values.set(key, value) },
    debounceMs: 0,
  });
  const cache = createWorkbenchLayoutCache({ layoutPersistence: persistence });
  try {
    const restored = cache.layout.getLayout("project")!;
    expect(restored.regions.main.widgets).toEqual([]);
    expect(restored.regions.side.widgets.map((widget) => widget.widgetId)).toEqual(["chat"]);
    expect(restored.regions.side.activeWidgetId).toBeUndefined();
  } finally {
    cache.layout.dispose();
  }
});
