import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";

test("returning to a viewer cannot restore its deleted parent", async () => {
  const { w } = createResourceViewerFixture();
  w.pages.registerPage({
    id: "container",
    ref: viewerPage("container"),
    path: "container",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "example.readers", id: "folder" }] },
    view: { kind: "view", id: "browser" },
  });
  w.pageLocations.navigate({
    kind: "page",
    page: viewerPage("reader"),
    resource: viewerResource("x"),
    parent: { kind: "page", page: viewerPage("container"), resource: viewerResource("folder", "folder") },
  });
  await w.navigation.openPage({ page: viewerPage("reader"), resource: viewerResource("y") });
  w.resources.removed(viewerResource("folder", "folder"));
  w.pageLocations.goBack();
  expect(w.pages.store.getState().location?.resource?.id).toBe("x");
  expect(w.pages.store.getState().location?.parent).toEqual({ page: viewerPage("home") });
});

test("resource removal also cleans a promoted contextual parent", async () => {
  const { w } = createResourceViewerFixture({ landing: false });
  const reader = w.pages.getPage("reader")!;
  w.pages.registerPage({
    id: "container",
    ref: viewerPage("container"),
    path: "container",
    modeId: "project",
    parentId: "home",
    resource: reader.resource,
    view: { kind: "view", id: "browser" },
  });
  await w.navigation.openPage({
    page: viewerPage("reader"),
    resource: viewerResource("x"),
    parent: { kind: "page", page: viewerPage("container"), resource: viewerResource("x") },
  });
  w.resources.removed(viewerResource("x"));
  expect(w.pages.store.getState().location).toEqual({ page: viewerPage("home") });
});
