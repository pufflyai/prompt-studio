import { expect, test } from "bun:test";
import { createLocalStorageLayoutPersistence } from "../../../persistence/local-storage-layout-persistence";
import { createDefaultWorkbenchLayout, type WorkbenchLayout } from "../../registries/layout/layout-types";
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
  Object.assign(layout.regions.side, { widgets: [pageTab, chat], activeWidgetId: "page-tab", visible: true });
  Object.assign(layout.regions.secondary, { widgets: [pageTab], visible: true });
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
    expect(restored.regions.side.visible).toBe(true);
    // Nothing is left in the bottom panel, so it closes.
    expect(restored.regions.secondary).toMatchObject({ widgets: [], visible: false });
  } finally {
    cache.layout.dispose();
  }
});

test("tabs that were saved for Main are removed and open nothing", () => {
  const layout = createDefaultWorkbenchLayout();
  const resource = { extensionId: "example", type: "document", id: "a" };
  layout.regions.main.widgets = [
    {
      widgetId: "saved",
      contributionId: "reader",
      resource,
      placementIdentity: { kind: "mode", modeId: "project", placementId: "reader", instanceKey: "a" },
    },
  ];
  const mainScope = 'workbench-main:["project","project","reader","[null,null]"]';
  const modeScope = 'workbench-mode:["project","project"]';
  const saved = new Map<string | undefined, WorkbenchLayout>([
    [mainScope, layout],
    [modeScope, createDefaultWorkbenchLayout()],
  ]);
  const cache = createWorkbenchLayoutCache({
    layoutPersistence: {
      getLayout: (scope) => saved.get(scope),
      setLayout: (next, scope) => void saved.set(scope, next),
      removeLayout: (scope) => void saved.delete(scope),
      listLayouts: () => [...saved].map(([scope, layout]) => ({ scope, layout })),
    },
  });
  expect(cache.listResources(createDefaultWorkbenchLayout())).toEqual([]);
  expect([...saved.keys()]).toEqual([modeScope]);
  cache.layout.dispose();
});
