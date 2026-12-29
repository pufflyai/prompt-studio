import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerPanel, viewerResource } from "./resource-viewer-test-fixture";

for (const operation of ["switch", "replace"] as const) {
  test(`${operation} to the current Main resource keeps its viewer and updates its reference`, () => {
    const { w } = createResourceViewerFixture({ document: true });
    const resource = { ...viewerResource("x"), metadata: { document: "one" } };
    w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource });
    const before = w.pages.getContent()!;
    expect(
      w.viewers.change(before.placementIdentity!, {
        operation,
        from: resource,
        resource: { ...resource, label: "Renamed" },
        position: { line: 7 },
      }),
    ).toBe("changed");
    expect(w.pages.getContent()).toMatchObject({
      widgetId: before.widgetId,
      resource: { label: "Renamed" },
      position: { line: 7 },
    });
  });
}

test("a captured completion is stale after its viewer closes and reopens", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("draft", "draft");
  const before = side();
  const complete = w.viewers.capture(before.placementIdentity!)!;
  w.closePlacement(before.placementIdentity!);
  await openSide("draft", "draft");
  expect(complete({ operation: "replace", resource: viewerResource("created") })).toBe("stale");
  expect(side().resource?.id).toBe("draft");
});

test("capturing a viewer survives pinning and moving it", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("draft", "draft");
  const before = side();
  const complete = w.viewers.capture(before.placementIdentity!)!;
  w.pinPlacement(before.placementIdentity!, false);
  w.movePanel(before.instanceId, "secondary");
  expect(complete({ operation: "replace", resource: viewerResource("created") })).toBe("changed");
  expect(w.layout.getActivePanel("secondary")?.resource?.id).toBe("created");
});

for (const kind of ["page", "panel"] as const) {
  test(`a ${kind} opening moves its preview to Main`, async () => {
    const { w } = createResourceViewerFixture();
    await w.navigation.openPanel({
      panel: viewerPanel,
      resource: viewerResource("x"),
      region: "side",
      open: "preview",
    });
    await w.navigation.openTarget(
      kind === "page"
        ? { kind, page: viewerPage("reader"), resource: viewerResource("x"), open: "pin" }
        : { kind, panel: viewerPanel, resource: viewerResource("x"), open: "pin", region: "main" },
    );
    expect(w.pages.getContent()).toMatchObject({
      resource: { id: "x" },
    });
    await w.navigation.openPanel({
      panel: viewerPanel,
      resource: viewerResource("y"),
      region: "side",
      open: "preview",
    });
    expect(
      w.layout
        .listPanelInstances("side")
        .map((panel) => panel.resource?.id)
        .sort(),
    ).toEqual(["y"]);
  });
}

for (const operation of ["close", "switch"] as const) {
  test(`a captured completion sees an intermediate ${operation} inside a batched command`, async () => {
    const { batchWorkbenchChanges } = await import("../../shared/store/workbench-batch");
    const { w, openSide, side } = createResourceViewerFixture();
    await openSide("draft", "draft");
    const identity = side().placementIdentity!;
    const complete = w.viewers.capture(identity)!;
    batchWorkbenchChanges(() => {
      if (operation === "close") {
        w.closePlacement(identity);
        w.modePlacements.openPlacement({ panel: viewerPanel, resource: viewerResource("draft", "draft"), open: "pin" });
      } else {
        w.viewers.change(identity, {
          operation: "switch",
          from: viewerResource("draft", "draft"),
          resource: viewerResource("other"),
        });
        w.viewers.change(identity, {
          operation: "switch",
          from: viewerResource("other"),
          resource: viewerResource("draft", "draft"),
        });
      }
    });
    expect(complete({ operation: "replace", resource: viewerResource("created") })).toBe("stale");
    expect(side().resource?.id).toBe("draft");
  });
}

test("a compound page opening moves a Side viewer to Main", async () => {
  const { w } = createResourceViewerFixture();
  w.modePlacements.openPlacement({ panel: viewerPanel, resource: viewerResource("x") });
  await w.navigation.openTarget({
    kind: "compound",
    targets: [{ kind: "page", page: viewerPage("reader"), resource: viewerResource("x"), open: "pin" }],
  });
  expect(w.pages.getContent()).toMatchObject({ resource: { id: "x" } });
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
});

test("a compound page opening returns a moved primary viewer to Main", async () => {
  const { w, openMain, other } = createResourceViewerFixture();
  await openMain("x");
  const caller = w.pages.getContent()!;
  w.movePanel(caller.widgetId, "side");
  other();
  await w.navigation.openTarget({
    kind: "compound",
    targets: [{ kind: "page", page: viewerPage("reader"), resource: viewerResource("x"), open: "pin" }],
  });
  expect(w.pages.getContent()).toMatchObject({ widgetId: caller.widgetId });
  expect(w.pages.store.getState().location?.resource?.id).toBe("x");
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
});
