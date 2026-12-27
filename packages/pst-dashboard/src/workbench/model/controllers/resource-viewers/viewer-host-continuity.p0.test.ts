import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";
import { isRetiredViewerHost, reopenViewerHost, viewerHostKey } from "./viewer-host-continuity";

test("replacement retains the current view while reopening its source creates independent view state", async () => {
  const { w } = createResourceViewerFixture();
  w.pages.registerPage({
    id: "compose",
    ref: viewerPage("compose"),
    path: "compose",
    modeId: "project",
    main: { kind: "view", presentation: "page", cardinality: "one", view: { kind: "view", id: "reader" } },
    slots: [],
  });
  await w.navigation.openPage({ page: viewerPage("compose") });
  const source = w.pages.getContent()!;
  const firstHost = viewerHostKey(w, source.widgetId);
  const replace = w.viewers.capture(source.placementIdentity!)!;
  expect(replace({ operation: "replace", page: viewerPage("reader"), resource: viewerResource("first") })).toBe(
    "changed",
  );
  const first = w.pages.getContent()!;
  expect(viewerHostKey(w, first.widgetId)).toBe(firstHost);
  expect(isRetiredViewerHost(w, source.widgetId)).toBe(true);

  await w.navigation.openPage({ page: viewerPage("compose") });
  reopenViewerHost(w, source.widgetId);
  const secondHost = viewerHostKey(w, source.widgetId);
  expect(secondHost).not.toBe(firstHost);
  const next = w.viewers.capture(w.pages.getContent()!.placementIdentity!)!;
  expect(next({ operation: "replace", page: viewerPage("reader"), resource: viewerResource("second") })).toBe(
    "changed",
  );
  expect(viewerHostKey(w, w.pages.getContent()!.widgetId)).toBe(secondHost);
  expect(viewerHostKey(w, first.widgetId)).toBe(firstHost);
});

for (const preference of [undefined, false, true]) {
  test(`a page menu keeps its ${preference ?? "unset"} preference when moved to a portable tab`, async () => {
    const { w } = createResourceViewerFixture();
    w.views.registerView({ id: "menu", title: "Tools", body: { kind: "react", render: () => null } });
    w.viewMenus.registerViewMenu({ id: "tools", ownerViewId: "reader", viewId: "menu", side: "right" });
    w.pages.registerPage({
      id: "compose",
      ref: viewerPage("compose"),
      path: "compose",
      modeId: "project",
      main: { kind: "view", presentation: "page", cardinality: "one", view: { kind: "view", id: "reader" } },
      slots: [],
    });
    await w.navigation.openPage({ page: viewerPage("compose") });
    const source = w.layout.listPanelInstances("main-right-menu")[0]!;
    const key = viewerHostKey(w, source.instanceId);
    if (preference !== undefined) w.panelMenuState.setOpen(`panel-menu:${source.instanceId}`, preference);
    w.movePanel(w.pages.getContent()!.widgetId, "side");
    const destination = w.layout.listPanelInstances("side-right-menu")[0]!;
    expect(destination).toBeDefined();
    expect(viewerHostKey(w, destination.instanceId)).toBe(key);
    const states = w.panelMenuState.store.getState().openByMenuId;
    const destinationId = `panel-menu:${destination.instanceId}`;
    if (preference === undefined) expect(Object.hasOwn(states, destinationId)).toBe(false);
    else expect(states[destinationId]).toBe(preference);
  });
}

test("a view keeps the open panels it declares when its page moves to a portable tab", async () => {
  const { w } = createResourceViewerFixture();
  w.pages.registerPage({
    id: "compose",
    ref: viewerPage("compose"),
    path: "compose",
    modeId: "project",
    main: { kind: "view", presentation: "page", cardinality: "one", view: { kind: "view", id: "reader" } },
    slots: [],
  });
  await w.navigation.openPage({ page: viewerPage("compose") });
  const source = w.pages.getContent()!.widgetId;
  w.panelMenuState.setSelection(
    ["tools", "outline"].map((id) => `view-panel:${source}:reader:${id}`),
    `view-panel:${source}:reader:tools`,
  );
  w.movePanel(source, "side");
  const destination = w.layout.listPanelInstances("side")[0]!.instanceId;
  expect(destination).not.toBe(source);
  expect(w.panelMenuState.store.getState().openByMenuId).toMatchObject({
    [`view-panel:${destination}:reader:tools`]: true,
    [`view-panel:${destination}:reader:outline`]: false,
  });
});
