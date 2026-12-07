import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerPanel, viewerResource } from "./resource-viewer-test-fixture";

test("a late draft completion cannot reopen a resource already reported as deleted", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("draft", "draft");
  const identity = side().placementIdentity!;
  const complete = w.viewers.capture(identity)!;
  w.resources.removed(viewerResource("created"));
  expect(
    complete({
      operation: "replace",
      resource: viewerResource("created"),
    }),
  ).toBe("stale");
  expect(side().resource?.id).toBe("draft");
});

test("a fresh authoritative opening can use the identity of a recreated resource", async () => {
  const { w } = createResourceViewerFixture();
  w.resources.removed(viewerResource("deleted"));
  const target = {
    kind: "page" as const,
    page: viewerPage("reader"),
    resource: { ...viewerResource("deleted"), label: "Recreated" },
  };
  await w.navigation.openTarget(target);
  expect(w.layout.getActivePanel("main")?.resource?.label).toBe("Recreated");
});

test("a held tab cannot acquire its first read lease after deletion", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("deleted");
  const identity = side().placementIdentity!;
  const hold = w.resources.onWillRemove(() => [identity]);
  try {
    w.resources.removed(viewerResource("deleted"));
    expect(side().placementIdentity).toEqual(identity);
    expect(w.viewers.captureDataContext(identity).isViewerCurrent?.()).toBe(false);
  } finally {
    hold.dispose();
    await w.dispose();
  }
});

test.each([
  "placement",
  "navigation",
  "page",
  "viewer",
])("reopening through %s gives a recreated resource a fresh read lease", async (path) => {
  const { w, side, openMain } = createResourceViewerFixture(
    path === "page" ? { tabs: true } : { viewerCardinality: "one" },
  );
  const resource = viewerResource("recreated");
  const open = () => {
    if (path === "page") return w.navigation.openPage({ page: viewerPage("reader"), resource, open: "pin" });
    if (path === "placement") return w.modePlacements.openPlacement({ panel: viewerPanel, resource });
    return w.navigation.openPanel({ panel: viewerPanel, resource, region: "side" });
  };
  const selected = () => (path === "page" ? w.layout.getActivePanel("main")! : side());
  try {
    if (path === "page") await openMain(resource.id);
    else await open();
    const identity = selected().placementIdentity!;
    const original = w.viewers.captureDataContext(identity);
    const generation = w.viewers.getDataGeneration(identity);
    const hold = w.resources.onWillRemove(() => [identity]);
    try {
      w.resources.removed(resource);
      if (path !== "page") w.layout.activatePanel(selected().instanceId);
      expect(w.viewers.captureDataContext(identity).isViewerCurrent?.()).toBe(false);
    } finally {
      hold.dispose();
    }

    if (path === "viewer") {
      await w.navigation.openTarget(
        { kind: "viewer", operation: "replace", from: resource, resource },
        w.viewers.captureContext(identity),
      );
    } else await open();
    expect(selected().placementIdentity).toEqual(identity);
    expect(w.viewers.isViewerPresented(identity)).toBe(true);
    expect(original.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(identity).isViewerCurrent?.()).toBe(true);
    expect(w.viewers.getDataGeneration(identity)).not.toBe(generation);
  } finally {
    await w.dispose();
  }
});
