import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";

test("A drop on vacant Main opens a page and never creates a locationless tab tray", async () => {
  const first = createResourceViewerFixture({ homePage: true });
  first.w.movePanel(first.w.pages.getContent()!.widgetId, "side");
  expect(first.w.pages.store.getState().activePageId).toBeUndefined();
  expect(first.w.shell.getPanelPolicy("main").acceptsTabs).toBe(false);
  await first.w.dispose();

  const restored = createResourceViewerFixture({
    homePage: true,
    saved: first.saved,
    locations: first.locations,
    boot: true,
  });
  expect(restored.w.pages.store.getState().activePageId).toBeUndefined();
  expect(restored.w.shell.getPanelPolicy("main").acceptsTabs).toBe(false);
  await restored.w.navigation.openTarget(
    { kind: "page", page: viewerPage("reader"), resource: viewerResource("record"), open: "pin" },
    { trayAction: "tab-drop" },
  );
  expect(restored.w.pages.store.getState().activePageId).toBe("reader");
  expect(restored.w.pages.getContent()?.resource?.id).toBe("record");
  expect(restored.w.layout.listPanelInstances("main")).toHaveLength(0);
  restored.w.pageLocations.goBack();
  expect(restored.w.pages.store.getState().activePageId).toBeUndefined();
  expect(restored.w.layout.listPanelInstances("main")).toHaveLength(0);
  await restored.w.dispose();
});
