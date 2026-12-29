import { expect, test } from "bun:test";
import { resourceLinkTarget } from "pst-api-contracts/extension-kernel";
import { toWorkbenchNavigationTarget } from "../../../extension-host/host/extension-navigation-target";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";

for (const compound of [false, true])
  test(`a resource link in another mode enters its owning page; compound=${compound}`, async () => {
    const { w, openMain } = createResourceViewerFixture();
    w.modes.registerMode({ id: "other-mode", activate() {} });
    w.pages.registerPage({
      id: "foreign-root",
      ref: viewerPage("foreign-root"),
      path: "foreign-root",
      modeId: "other-mode",
    });
    w.pages.registerPage({
      id: "foreign",
      ref: viewerPage("foreign"),
      path: "foreign",
      modeId: "other-mode",
      resource: w.pages.getPage("reader")!.resource,
      parentId: "foreign-root",
      view: { kind: "view", id: "reader" },
    });
    await openMain("source");
    const link = toWorkbenchNavigationTarget(
      resourceLinkTarget({ kind: "page", page: viewerPage("foreign"), resource: viewerResource("linked") }),
    );
    if (link.kind !== "page") throw new Error("Expected page link");
    await w.navigation.openTarget(compound ? { kind: "compound", targets: [link] } : link);
    expect(w.modes.getActiveModeId()).toBe("other-mode");
    expect(w.pages.getContent()?.resource?.id).toBe("linked");
  });

test("a multi-result resource path retains every explicitly pinned result in Side", async () => {
  const { w, openMain } = createResourceViewerFixture();
  await openMain("source");
  const location = w.pages.store.getState().location;
  await w.navigation.openTarget(
    toWorkbenchNavigationTarget(
      resourceLinkTarget({
        kind: "compound",
        targets: ["first", "second"].map((id) => ({
          kind: "page",
          page: viewerPage("reader"),
          resource: viewerResource(id),
          open: "pin",
        })),
      }),
    ),
  );
  expect(w.pages.store.getState().location).toEqual(location);
  expect(w.layout.listPanelInstances("side").map((item) => [item.resource?.id, item.tabRetention])).toEqual([
    ["first", "persistent"],
    ["second", "persistent"],
  ]);
});

test("a resource page link opens an unpinned Side preview without replacing Main", async () => {
  const { w, openMain } = createResourceViewerFixture();
  await openMain("source");
  const location = w.pages.store.getState().location;
  const main = w.pages.getContent();
  w.shell.setRegionOpen("side", false);
  for (const type of ["record", "draft"]) {
    await w.navigation.openTarget({
      kind: "page",
      page: viewerPage("reader"),
      resource: viewerResource(type, type),
      region: "side",
      open: "preview",
      section: { anchors: [{ id: "details", heading: "Details" }] },
    });
    expect(w.pages.store.getState().location).toEqual(location);
    expect(w.pages.getContent()).toEqual(main);
    expect(w.layout.getActivePanel("side")).toMatchObject({
      resource: { id: type, type },
      tabRetention: "preview",
      pageContext: { page: viewerPage("reader") },
      section: { anchors: [{ id: "details", heading: "Details" }] },
    });
    expect(w.shell.getPanelPolicy("side").open).toBe(true);
  }
  expect(w.layout.listPanelInstances("side")).toHaveLength(1);
});

test("a denied Side page link preserves its source and existing resources", async () => {
  const { w, openMain } = createResourceViewerFixture({ sideCanOpen: false });
  await openMain("source");
  w.shell.setRegionOpen("side", false);
  const location = w.pages.store.getState().location;
  await expect(
    w.navigation.openTarget({
      kind: "page",
      page: viewerPage("reader"),
      resource: viewerResource("linked"),
      region: "side",
      open: "preview",
    }),
  ).rejects.toThrow();
  expect(w.pages.store.getState().location).toEqual(location);
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
});

test("a page link reuses an existing pinned Side resource without unpinning it", async () => {
  const { w, openMain, openSide, side } = createResourceViewerFixture();
  await openMain("source");
  await openSide("linked");
  const id = side().instanceId;
  await w.navigation.openTarget({
    kind: "page",
    page: viewerPage("reader"),
    resource: viewerResource("linked"),
    region: "side",
    open: "preview",
  });
  expect(side().instanceId).toBe(id);
  expect(side().tabRetention).toBe("persistent");
  expect(w.pages.getContent()?.resource?.id).toBe("source");
});

test("following a Side preview keeps its source and Main visible", async () => {
  const { w, openMain, side } = createResourceViewerFixture();
  await openMain("main");
  const target = (id: string) =>
    toWorkbenchNavigationTarget(
      resourceLinkTarget({
        kind: "page",
        page: viewerPage("reader"),
        resource: viewerResource(id),
      }),
    );
  await w.navigation.openTarget(target("source"));
  const source = side();
  expect(source.tabRetention).toBe("preview");
  const invocation = w.viewers.captureContext(source.placementIdentity);
  await w.navigation.openTarget(target("linked"), invocation);

  expect(w.pages.getContent()?.resource?.id).toBe("main");
  expect(side()).toMatchObject({ tabRetention: "preview", resource: { id: "linked" } });
  expect(w.layout.listPanelInstances("side").find((item) => item.instanceId === source.instanceId)?.resource?.id).toBe(
    "source",
  );
  expect(invocation.isViewerCurrent?.()).toBe(true);
});
