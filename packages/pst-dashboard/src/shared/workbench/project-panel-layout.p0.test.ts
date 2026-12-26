import { expect, test } from "bun:test";
import { createWorkbench } from "@/workbench/public/index";
import { migrateProjectPanelLayout } from "./project-panel-layout";

test("merges saved Project tabs without discarding either preview or changing another mode", () => {
  const w = createWorkbench();
  const saved = structuredClone(w.layout.getLayout());
  const tab = (widgetId: string) => ({ widgetId, contributionId: widgetId, tabRetention: "preview" as const });
  saved.regions.side.widgets = [tab("notes")];
  saved.regions.secondary.widgets = [tab("terminal")];
  saved.regions.secondary.visible = true;
  saved.activeWidgetId = saved.regions.secondary.activeWidgetId = "terminal";
  expect(migrateProjectPanelLayout(saved, 'workbench-mode:["project","other"]')).toBe(saved);
  const scope = 'workbench-mode:["one","project"]';
  const restored = migrateProjectPanelLayout(saved, scope);
  expect(restored.regions.side).toMatchObject({
    activeWidgetId: "terminal",
    visible: true,
    widgets: [tab("notes"), { widgetId: "terminal", tabRetention: "persistent" }],
  });
  expect(restored.regions.secondary.widgets).toEqual([]);
  expect(migrateProjectPanelLayout(restored, scope)).toBe(restored);
  w.dispose();
});

test("a lone preview stays temporary when its panel moves to Side", () => {
  const w = createWorkbench();
  const saved = structuredClone(w.layout.getLayout());
  const tab = { widgetId: "preview", contributionId: "notes", tabRetention: "preview" as const };
  saved.regions.secondary.widgets = [tab];
  expect(migrateProjectPanelLayout(saved, 'workbench-mode:["one","project"]').regions.side.widgets).toEqual([tab]);
  w.dispose();
});

test("Project snapshots can omit either auxiliary region", () => {
  const w = createWorkbench();
  const saved = structuredClone(w.layout.getLayout());
  const scope = 'workbench-mode:["one","project"]';
  const tab = { widgetId: "terminal", contributionId: "terminal" };
  saved.regions.secondary.widgets = [tab];
  Reflect.deleteProperty(saved.regions, "side");
  expect(migrateProjectPanelLayout(saved, scope).regions.side.widgets).toEqual([tab]);
  Reflect.deleteProperty(saved.regions, "secondary");
  expect(migrateProjectPanelLayout(saved, scope)).toBe(saved);
  w.dispose();
});
