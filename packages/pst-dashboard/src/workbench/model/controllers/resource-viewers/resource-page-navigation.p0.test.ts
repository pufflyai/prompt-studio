import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";
import { viewerHostKey } from "./viewer-host-continuity";

for (const collection of [false, true]) {
  test(`navigateToParent brings its resource from Side into Main; collection=${collection}`, async () => {
    const { w, openSide, side } = createResourceViewerFixture({ collection });
    w.pages.registerPage({
      ...w.pages.getPage("other")!,
      id: "child",
      ref: viewerPage("child"),
      path: "child",
      parentId: "reader",
    });
    w.navigationTrees.registerContribution({
      id: "child",
      owner: viewerPage("child"),
      sourceExtensionId: "example.readers",
      declarationIndex: 0,
      slot: "content",
      getSections: () => [],
    });
    await openSide("a");
    const host = viewerHostKey(w, side().instanceId);
    await w.navigation.openPage({
      page: viewerPage("child"),
      parent: { kind: "page", page: viewerPage("reader"), resource: viewerResource("a") },
    });
    expect(w.pageLocations.navigateToParent().ok).toBe(true);
    const main = w.pages.getContent() ?? w.layout.getActivePanel("main")!;
    expect(main.resource?.id).toBe("a");
    expect(w.layout.listPanelInstances("side")).toHaveLength(0);
    expect(viewerHostKey(w, "instanceId" in main ? main.instanceId : main.widgetId)).toBe(host);
    w.pageLocations.goBack();
    expect(w.pages.store.getState().activePageId).toBe("home");
  });
}

test("leaving an app reopens the resource shown in Main before it", async () => {
  for (const collection of [false, true]) {
    const { w, openMain } = createResourceViewerFixture({ collection });
    w.modes.registerMode({ id: "app", chrome: { sidenav: false }, activate() {} });
    w.pages.registerPage({
      ...w.pages.getPage("other")!,
      id: "app",
      ref: viewerPage("app"),
      path: "app",
      modeId: "app",
    });
    await openMain("a");
    w.pageLocations.navigate({ kind: "page", page: viewerPage("app") });
    w.pageLocations.navigateToPreviousMode();
    expect(w.modes.getActiveModeId()).toBe("project");
    expect((w.pages.getContent() ?? w.layout.getActivePanel("main"))?.resource?.id).toBe("a");
  }
});

test("default-page navigation reclaims a moved resource-free singleton", () => {
  const w = createWorkbench({ defaultPage: viewerPage("home") });
  w.modes.registerMode({ id: "project", activate() {} });
  w.views.registerView({ id: "home", title: "Home", body: { kind: "react", render: () => null } });
  w.pages.registerPage({
    id: "home",
    ref: viewerPage("home"),
    path: "home",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  w.pageLocations.setProject("project");
  w.pageLocations.navigateToDefaultPage();
  const host = viewerHostKey(w, w.pages.getContent()!.widgetId);
  w.movePanel(w.pages.getContent()!.widgetId, "side");
  expect(w.pageLocations.navigateToDefaultPage().ok).toBe(true);
  expect(w.pages.getContent()?.viewId).toBe("home");
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
  expect(viewerHostKey(w, w.pages.getContent()!.widgetId)).toBe(host);
});
