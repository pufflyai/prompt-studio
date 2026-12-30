import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { viewerHostKey } from "../resource-viewers/viewer-host-continuity";

const ref = (id: string) => ({ kind: "page" as const, extensionId: "example", id });
interface FixtureOptions {
  reuseViewForResources?: boolean;
}
const fixture = (options: FixtureOptions = {}) => {
  const w = createWorkbench();
  w.modes.registerMode({ id: "project", activate() {} });
  for (const id of ["content", "landing", "tool"])
    w.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
  w.pages.registerPage({
    id: "home",
    ref: ref("home"),
    path: "home",
    modeId: "project",
    view: { kind: "view", id: "content" },
  });
  w.pages.registerPage({
    id: "document",
    ref: ref("document"),
    path: "document",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
    view: { kind: "view", id: "content" },
    empty: { kind: "view", id: "landing" },
    ...(options.reuseViewForResources ? { reuseViewForResources: true } : {}),
  });
  w.pages.registerPage({
    id: "empty",
    ref: ref("empty"),
    path: "empty",
    modeId: "project",
  });
  w.modePlacements.registerPlacement({
    id: "tool",
    ref: { kind: "placement", extensionId: "example", id: "tool" },
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "tool" }, presence: "open" },
  });
  w.pageLocations.setProject("project");
  const navigate = (id: string, resource?: string) =>
    w.pageLocations.navigate({
      kind: "page",
      page: ref(id),
      ...(resource ? { resource: { type: "document", id: resource } } : {}),
    });
  navigate("home");
  return { w, navigate };
};

test("moving away the last page leaves a page destination without a tab tray", () => {
  const { w, navigate } = fixture();
  w.movePanel(w.pages.getContent()!.widgetId, "side");
  expect(w.pages.store.getState().activePageId).toBeUndefined();
  expect(w.shell.getPanelPolicy("main")).toMatchObject({ acceptsTabs: false, showHeader: false });
  navigate("document", "a");
  expect(w.pages.store.getState().activePageId).toBe("document");
  expect(w.shell.getPanelPolicy("main")).toMatchObject({ acceptsTabs: false, showHeader: false });
});

test("page-owned primary changes clear ordinary derived auxiliary resources", () => {
  const { w, navigate } = fixture();
  navigate("document", "a");
  w.layout.registerWidget({ id: "derived", rendererId: "derived", title: "Derived", region: "secondary" });
  w.layout.openWidget("derived", { resource: { type: "derived", id: "a-child" } });
  expect(w.layout.getLayout().regions.secondary.widgets).toHaveLength(1);
  navigate("document", "b");
  expect(w.layout.getLayout().regions.secondary.widgets).toEqual([]);
});

test("a page view rejects Main tabs independently of its header and keeps auxiliary tabs available", () => {
  const { w } = fixture();
  const side = w.layout.getActivePanel("side")!;
  expect(w.shell.getPanelPolicy("main").acceptsTabs).toBe(false);
  expect(w.getPanelDestinations(side.instanceId)).toEqual(["secondary", "side"]);
  expect(w.composition.panelsFor("main").addable).toEqual([]);
  w.shell.setHeaderVisible("main", true);
  expect(w.shell.getPanelPolicy("main").acceptsTabs).toBe(false);
  expect(() => w.movePanel(side.instanceId, "main")).toThrow();
  expect(() =>
    w.modePlacements.openPlacement({
      panel: { kind: "placement", extensionId: "example", id: "tool" },
      region: "main",
    }),
  ).toThrow();
  expect(w.layout.getActivePanel("side")?.instanceId).toBe(side.instanceId);
});

test("page-owned resource focus publishes changes without a Main tab", () => {
  const { w, navigate } = fixture();
  const changed: (string | undefined)[] = [];
  const subscription = w.onDidChangeActiveResource((resource) => changed.push(resource?.id));
  navigate("document", "a");
  navigate("document", "b");
  navigate("document");
  expect(changed).toEqual(["a", "b", undefined]);
  subscription.dispose();
});

test("page content has move destinations without tab close or pin actions", () => {
  const { w } = fixture();
  const content = w.pages.getContent()!;
  expect(w.layout.getLayout().regions.main.widgets).toEqual([]);
  expect(w.getPanelDestinations(content.widgetId)).toEqual(["secondary", "side"]);
  expect(() => w.closePlacement(content.placementIdentity!)).toThrow();
  expect(() => w.pinPlacement(content.placementIdentity!, false)).toThrow();
  expect(w.pages.getContent()).toBe(content);
  expect(w.host.getOpenPlacementIds().has(content.widgetId)).toBe(true);
});

test("content without a page opens in its own panel when a link asks for Main", async () => {
  const { w, navigate } = fixture();
  navigate("empty");
  const panel = { kind: "placement" as const, extensionId: "example", id: "tool" };
  await w.navigation.openTarget({
    kind: "compound",
    targets: [
      { kind: "page", page: ref("home") },
      { kind: "panel", panel, region: "main" },
    ],
  });
  expect(w.pages.store.getState().activePageId).toBe("home");
  expect(w.layout.getActivePanel("side")?.viewId).toBe("tool");
});

test("resource navigation replaces the single page view and can show its declared landing", () => {
  const { w, navigate } = fixture();
  expect(navigate("document", "a").ok).toBe(true);
  expect(navigate("document", "b").ok).toBe(true);
  expect(w.layout.listPanelInstances("main")).toEqual([]);
  expect(w.pages.getContent()?.resource?.id).toBe("b");
  expect(w.getPrimaryResource()?.id).toBe("b");
  expect(w.getActiveResource()?.id).toBe("b");
  expect(w.getOpenResources().map((resource) => resource.id)).toContain("b");
  expect(navigate("document").ok).toBe(true);
  expect(w.layout.listPanelInstances("main")).toEqual([]);
  expect(w.pages.getContent()).toBeUndefined();
  expect(w.getPrimaryResource()).toBeUndefined();
  expect(w.pages.store.getState().activePageId).toBe("document");
});

test("a browsing page reuses its Main view as the routed resource changes", () => {
  const { w, navigate } = fixture({ reuseViewForResources: true });
  navigate("document", "a");
  const first = w.pages.getContent()!;
  expect(first.resource?.id).toBe("a");
  const hostKey = viewerHostKey(w, first.widgetId);

  navigate("document", "b");
  const second = w.pages.getContent()!;
  expect(second.resource?.id).toBe("b");
  expect(viewerHostKey(w, second.widgetId)).toBe(hostKey);
  expect(w.layout.getLayout().regions.main.widgets).toEqual([]);

  const lease = w.viewers.captureContext(second.placementIdentity);
  w.movePanel(second.widgetId, "side");
  expect(w.layout.getActivePanel("side")?.resource?.id).toBe("b");
  navigate("document", "c");
  expect(w.pages.getContent()?.resource?.id).toBe("c");
  expect(lease.isViewerCurrent?.()).toBe(true);
  expect(viewerHostKey(w, w.pages.getContent()!.widgetId)).not.toBe(hostKey);
  expect(w.layout.getActivePanel("side")?.resource?.id).toBe("b");
});

test("caller-relative replacement preserves the browsing page's viewer host", async () => {
  const { w, navigate } = fixture({ reuseViewForResources: true });
  navigate("document", "a");
  const source = w.pages.getContent()!;
  const hostKey = viewerHostKey(w, source.widgetId);

  await w.viewers.change(source.placementIdentity!, {
    operation: "replace",
    from: source.resource,
    resource: { type: "document", id: "b" },
  });

  const destination = w.pages.getContent()!;
  expect(destination.resource?.id).toBe("b");
  expect(viewerHostKey(w, destination.widgetId)).toBe(hostKey);
});
