import { expect, test } from "bun:test";
import { createResourceViewerFixture, viewerPage, viewerResource } from "./resource-viewer-test-fixture";
import { viewerHostKey } from "./viewer-host-continuity";

const target = (id: string, page = "reader") => ({
  kind: "page" as const,
  page: viewerPage(page),
  resource: viewerResource(id),
  open: "pin" as const,
});

test("opening an existing Side resource in its page preserves its live host in Main", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("a");
  const host = viewerHostKey(w, side().instanceId);
  await w.navigation.openPage(target("a"));
  expect(w.pages.store.getState().activePageId).toBe("reader");
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
  const tab = w.pages.getContent()!;
  expect(tab.resource?.id).toBe("a");
  expect(viewerHostKey(w, tab.widgetId)).toBe(host);
});

test("opening a resource from another page uses its own page", async () => {
  const { w, other } = createResourceViewerFixture();
  other();
  await w.navigation.openTarget(target("a"));
  expect(w.pages.getContent()?.resource?.id).toBe("a");
  expect(w.pages.store.getState().activePageId).toBe("reader");
});

test("Back returns from a resource page to the page that opened it", () => {
  const { w } = createResourceViewerFixture();
  expect(w.pageLocations.navigate(target("a")).ok).toBe(true);
  expect(w.pages.getContent()?.resource?.id).toBe("a");
  w.pageLocations.goBack();
  expect(w.pages.store.getState().activePageId).toBe("home");
});

test("compound resource opens activate the destination page after the pages before it", async () => {
  const { w } = createResourceViewerFixture();
  await w.navigation.openTarget({
    kind: "compound",
    targets: [{ kind: "page", page: viewerPage("other") }, { kind: "page", page: viewerPage("home") }, target("a")],
  });
  expect(w.pages.store.getState().activePageId).toBe("reader");
  expect(w.pages.getContent()?.resource?.id).toBe("a");
  expect(w.shell.getPanelPolicy("main").acceptsTabs).toBe(false);
});

test("a resource opens the page the target names, not the page that shares its view", async () => {
  const { w } = createResourceViewerFixture();
  w.pages.registerPage({
    ...w.pages.getPage("reader")!,
    id: "second-reader",
    ref: viewerPage("second-reader"),
    path: "second-reader",
    panelView: undefined,
    view: { kind: "view", id: "reader" },
  });
  await w.navigation.openTarget(target("a", "second-reader"));
  expect(w.pages.store.getState().activePageId).toBe("second-reader");
  expect(w.pages.getContent()?.resource?.id).toBe("a");
});
