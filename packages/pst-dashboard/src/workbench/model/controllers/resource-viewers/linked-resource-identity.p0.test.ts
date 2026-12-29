import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerPanel, viewerResource } from "./resource-viewer-test-fixture";
import { viewerHostKey } from "./viewer-host-continuity";

for (const method of ["boot", "switchProject"] as const)
  test.each([
    false,
    true,
  ])(`restoring a project's linked resource compares both viewers in that project (${method}, qualified panel: %s)`, async (qualified) => {
    const { w, locations } = createResourceViewerFixture();
    try {
      expect(w.pageLocations.switchProject("destination").ok).toBe(true);
      const bare = { type: "record", id: "x" };
      const resolved = { ...viewerResource("x"), projectId: "destination" };
      await w.navigation.openPanel({
        panel: viewerPanel,
        resource: qualified ? resolved : bare,
        region: "side",
        open: "pin",
      });
      expect(w.pageLocations.switchProject("project").ok).toBe(true);
      locations.set("destination", {
        ...locations.get("destination")!,
        location: { page: viewerPage("reader"), resource: qualified ? bare : resolved },
      });
      expect(w.pageLocations[method]("destination").ok).toBe(true);
      expect(w.pages.getContent()?.resource).toBeUndefined();
      expect(w.layout.listPanelInstances("side")).toHaveLength(1);
    } finally {
      w.dispose();
    }
  });

test("opening a resolved resource transfers the linked Main viewer before its reference is refreshed", async () => {
  const { w, openSide } = createResourceViewerFixture();
  expect(
    w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource: { type: "record", id: "x" } }).ok,
  ).toBe(true);
  await openSide("x");
  expect(w.layout.listPanelInstances("side")).toHaveLength(1);
  expect(w.pages.getContent()?.resource).toBeUndefined();
});

test("linked identity keeps projects, declared documents, and explicit owners distinct", () => {
  const { w } = createResourceViewerFixture({ document: true });
  const key = w.pages.resourceReferenceKey;
  const bare = { type: "record", id: "x" };
  expect(key(bare)).toBe(key(viewerResource("x")));
  expect(key(bare)).not.toBe(key({ ...viewerResource("x"), projectId: "another-project" }));
  expect(key(bare)).not.toBe(key({ ...viewerResource("x"), extensionId: "another.owner" }));
  expect(key({ ...bare, metadata: { document: "one" } })).not.toBe(key({ ...bare, metadata: { document: "two" } }));
});

test("another extension declaring the same local kind does not change an existing linked viewer's owner", async () => {
  const { w, openSide } = createResourceViewerFixture();
  expect(
    w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource: { type: "record", id: "x" } }).ok,
  ).toBe(true);
  w.pages.registerPage({
    ...w.pages.getPage("reader")!,
    id: "other-owner-reader",
    ref: { kind: "page", extensionId: "another.owner", id: "reader" },
    path: "other-owner-reader",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "another.owner", id: "record" }] },
    panelView: undefined,
  });
  await openSide("x");
  expect(w.layout.listPanelInstances("side")).toHaveLength(1);
  expect(w.pages.getContent()?.resource).toBeUndefined();
});

test("ambiguous local kind names reuse only the explicitly declared panel owner", async () => {
  const { w } = createResourceViewerFixture();
  const other = { kind: "placement" as const, extensionId: "another.owner", id: "reader" };
  w.modePlacements.registerPlacement({
    id: "other-owner-reader",
    ref: other,
    modeId: "project",
    region: "side",
    item: {
      kind: "binding",
      binding: {
        kinds: [{ kind: "resource-kind", extensionId: "another.owner", id: "record" }],
        view: { kind: "view", id: "reader" },
      },
    },
  });
  w.pages.registerPage({
    ...w.pages.getPage("reader")!,
    id: "other-owner-reader",
    ref: { kind: "page", extensionId: "another.owner", id: "reader" },
    path: "other-owner-reader",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "another.owner", id: "record" }] },
    panelView: other,
  });
  const link = { type: "record", id: "x" };
  await w.navigation.openPanel({ panel: viewerPanel, resource: link, region: "side", open: "pin" });
  const first = w.layout.getActivePanel("side")!;
  await w.navigation.openPanel({ panel: viewerPanel, resource: viewerResource("x"), region: "side", open: "pin" });
  expect(w.layout.listPanelInstances("side")).toHaveLength(1);
  expect(w.layout.getActivePanel("side")?.instanceId).toBe(first.instanceId);
  await w.navigation.openPanel({ panel: other, resource: link, region: "side", open: "pin" });
  expect(w.layout.listPanelInstances("side")).toHaveLength(2);
});

test("a linked Main viewer restores from its existing saved layout and still moves to Side", async () => {
  const original = createResourceViewerFixture();
  const link = { type: "record", id: "x" };
  expect(
    original.w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource: link, open: "pin" }).ok,
  ).toBe(true);
  const identity = original.w.pages.getContent()!.widgetId;
  const reopened = createResourceViewerFixture({
    saved: original.saved,
    locations: original.locations,
    boot: true,
  });
  expect(reopened.w.pages.getContent()?.widgetId).toBe(identity);
  await reopened.openSide("x");
  expect(reopened.w.pages.getContent()?.resource).toBeUndefined();
  expect(reopened.w.layout.listPanelInstances("side")).toHaveLength(1);
});

test("resolving a linked reference retains its host and commands", () => {
  const { w } = createResourceViewerFixture();
  expect(
    w.pageLocations.navigate({
      kind: "page",
      page: viewerPage("reader"),
      resource: { type: "record", id: "x" },
      open: "pin",
    }).ok,
  ).toBe(true);
  const current = () => w.pages.getContent()!;
  const previous = current();
  const previousId = current().widgetId;
  const host = viewerHostKey(w, previousId);
  const captured = w.viewers.captureContext(previous.placementIdentity!);
  w.pages.registerPage({
    ...w.pages.getPage("reader")!,
    id: "other-owner-reader",
    ref: { kind: "page", extensionId: "another.owner", id: "reader" },
    path: "other-owner-reader",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "another.owner", id: "record" }] },
    panelView: undefined,
  });
  expect(w.viewers.refreshReference(viewerResource("x"), {})).toBe(true);
  expect(current().widgetId).toBe(previousId);
  expect(viewerHostKey(w, current().widgetId)).toBe(host);
  expect(captured.isViewerCurrent?.()).toBe(true);
  expect(current().resource).toEqual(viewerResource("x"));
});

test.each([false, true])("hydrating a linked page retains Main before replay (another owner: %s)", (anotherOwner) => {
  const { w } = createResourceViewerFixture();
  const link = { type: "record", id: "x" };
  expect(w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource: link, open: "pin" }).ok).toBe(
    true,
  );
  const current = () => w.pages.getContent();
  const previous = current()!;
  const previousId = previous.widgetId;
  const host = viewerHostKey(w, previousId);
  const captured = w.viewers.captureContext(previous.placementIdentity!);
  const resolved = { ...viewerResource("x"), label: "Current title", metadata: { writable: true } };
  if (anotherOwner)
    w.pages.registerPage({
      ...w.pages.getPage("reader")!,
      id: "other-owner-reader",
      ref: { kind: "page", extensionId: "another.owner", id: "reader" },
      path: "other-owner-reader",
      resource: { kinds: [{ kind: "resource-kind", extensionId: "another.owner", id: "record" }] },
      panelView: undefined,
    });
  w.pages.refreshResource({ ...resolved, extensionId: "another.owner" });
  w.pages.refreshResource({ ...resolved, projectId: "another-project" });
  expect(current()?.resource).toEqual(link);
  w.pages.refreshResource(resolved);
  expect(current()?.resource).toMatchObject({ id: "x", label: "Current title", metadata: { writable: true } });
  expect(current()?.widgetId).toBe(previousId);
  expect(captured.isViewerCurrent?.()).toBe(true);
  const location = w.pages.store.getState().location!;
  expect(w.pageLocations.replay({ ...location, resource: resolved }).ok).toBe(true);
  const currentId = current()?.widgetId;
  expect(currentId).toBe(previousId);
  expect(viewerHostKey(w, currentId!)).toBe(host);
  expect(captured.isViewerCurrent?.()).toBe(true);
  expect(current()?.resource).toEqual(resolved);
  w.dispose();
});
