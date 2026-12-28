import { describe, expect, test } from "bun:test";
import { createTreeNavigator } from "../../../renderers/tree/tree-navigator";
import { createWorkbench, type WorkbenchCore } from "../../workbench-core";
import { getWorkbenchRenderers } from "../../workbench-renderers";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerResource,
} from "../resource-viewers/resource-viewer-test-fixture";
import { createLevelNavigation } from "./navigation-level-composition";

const registerPage = (workbench: WorkbenchCore, pageId: string, resourceKind?: string) => {
  const viewId = `test.${pageId}.view`;
  const page = { extensionId: "test", kind: "page" as const, id: pageId };
  workbench.views.registerView({ id: viewId, title: pageId, body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: `test.page.${pageId}`,
    ref: page,
    title: pageId,
    path: pageId,
    modeId: "project",
    ...(resourceKind ? { resource: { kinds: [{ kind: "resource-kind" as const, id: resourceKind }] } } : {}),
    main: { kind: "panels", empty: { kind: "view", id: viewId } },
    slots: [],
  });
  return page;
};
const contribute = (
  workbench: WorkbenchCore,
  owner: { kind: "mode" | "page"; id: string; extensionId: string },
  slot: "header" | "content" | "footer",
  sections: (resource?: { id: string }) => { id: string; nodes: { id: string; label: string }[] }[],
) =>
  workbench.navigationTrees.registerContribution({
    id: `${owner.id}.${slot}`,
    owner,
    sourceExtensionId: owner.extensionId,
    declarationIndex: 0,
    slot,
    getSections: ({ resource }) => sections(resource),
  });
const rows = (sections: { nodes: { id: string; pinnedOnly?: boolean }[] }[]) =>
  sections.flatMap((section) => section.nodes).map((node) => (node.pinnedOnly ? `pinned:${node.id}` : node.id));
const project = { kind: "mode" as const, id: "project", extensionId: "pstdio" };
const setup = () => {
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.pageLocations.setProject("one");
  return { workbench, navigation: createLevelNavigation(workbench) };
};

describe("level navigation", () => {
  test("a Sidenav row with a required resource uses normal navigation validation", async () => {
    const { workbench } = setup();
    const level = registerPage(workbench, "level", "ticket");
    contribute(workbench, { kind: "page", id: "test.page.level", extensionId: "test" }, "content", () => [
      { id: "items", nodes: [] },
    ]);
    workbench.modes.setActiveMode("project");
    getWorkbenchRenderers(workbench).registerTreeRenderer({
      id: "navigation",
      title: "Navigation",
      getBody: () => [],
      getChildren: () => [],
    });
    const errors: unknown[] = [];
    createTreeNavigator({
      workbench,
      treeViewId: "navigation",
      isSidenav: true,
      onOpenResourceError: (e) => errors.push(e),
    })({ nodeId: "level", intent: { id: "target", payload: { kind: "page", page: level } } });
    await Bun.sleep(0);
    expect(errors).toHaveLength(1);
    expect(workbench.pages.store.getState().navigationLocation).toBeUndefined();
    await workbench.dispose();
  });

  test("entering a Sidenav level leaves an empty Main empty", () => {
    const { workbench, navigation } = setup();
    const level = registerPage(workbench, "level");
    contribute(workbench, { kind: "page", id: "test.page.level", extensionId: "test" }, "content", () => [
      { id: "items", nodes: [] },
    ]);
    workbench.modes.setActiveMode("project");
    const layout = workbench.layout.getLayout();
    createTreeNavigator({ workbench, treeViewId: "navigation", isSidenav: true })({
      nodeId: "level",
      intent: { id: "target", payload: { kind: "page", page: level } },
    });
    expect(workbench.pages.store.getState().location).toBeUndefined();
    expect(workbench.layout.getLayout()).toBe(layout);
    expect(navigation.getGroupScope()?.active).toContain("level");
    workbench.dispose();
  });
  test("entering and leaving a Sidenav level preserves Main's page and layout", async () => {
    const { workbench, navigation } = setup();
    const home = registerPage(workbench, "home");
    const level = registerPage(workbench, "level");
    contribute(workbench, project, "content", () => [{ id: "root", nodes: [{ id: "home", label: "Home" }] }]);
    contribute(workbench, { kind: "page", id: "test.page.level", extensionId: "test" }, "content", () => [
      { id: "level", nodes: [{ id: "item", label: "Item" }] },
    ]);
    workbench.pageLocations.navigate({ kind: "page", page: home });
    const location = workbench.pages.store.getState().location;
    const layout = workbench.layout.getLayout();
    getWorkbenchRenderers(workbench).registerTreeRenderer({
      id: "navigation",
      title: "Navigation",
      getBody: () => [],
      getChildren: () => [],
    });
    const navigate = createTreeNavigator({ workbench, treeViewId: "navigation", isSidenav: true });
    navigate({ nodeId: "level", intent: { id: "target", payload: { kind: "page", page: level } } });
    await Bun.sleep(0);
    expect(workbench.pages.store.getState().location).toBe(location);
    expect(workbench.layout.getLayout()).toBe(layout);
    expect(rows(await navigation.getSections("content"))).toEqual(["item", "pinned:home"]);
    await workbench.commands.executeCommand("workbench.action.navigateToRootLevel");
    expect(rows(await navigation.getSections("content"))).toEqual(["home"]);
    expect(workbench.pages.store.getState().location).toBe(location);
    expect(workbench.layout.getLayout()).toBe(layout);
    createTreeNavigator({ workbench, treeViewId: "navigation" })({
      nodeId: "level",
      intent: { id: "target", payload: { kind: "page", page: level } },
    });
    await Bun.sleep(0);
    expect(workbench.pages.store.getState().activePageId).toBe("test.page.level");
    expect(workbench.pages.store.getState().navigationLocation).toBeUndefined();
    await workbench.dispose();
  });
  test("opening a resource from a Side widget keeps project navigation until the page is reopened", async () => {
    const { w, side } = createResourceViewerFixture({ homePage: true });
    const navigation = createLevelNavigation(w);
    const home = viewerPage("home");
    contribute(w, project, "content", () => [{ id: "root", nodes: [{ id: "home", label: "Home" }] }]);
    contribute(w, home, "content", () => [{ id: "items", nodes: [{ id: "item", label: "Item" }] }]);
    const visibleRows = async () => rows(await navigation.getSections("content"));
    expect(await visibleRows()).toEqual(["item", "pinned:home"]);
    await w.commands.executeCommand("workbench.action.navigateToRootLevel");
    expect(await visibleRows()).toEqual(["home"]);

    await w.navigation.openTarget({
      kind: "page",
      page: viewerPage("reader"),
      resource: viewerResource("session-1"),
      region: "side",
    });
    expect(side().resource?.id).toBe("session-1");
    expect(w.pages.store.getState().location?.page).toEqual(home);
    expect(await visibleRows()).toEqual(["home"]);

    await w.navigation.openTarget({ kind: "page", page: home });
    expect(await visibleRows()).toEqual(["item", "pinned:home"]);
    await w.dispose();
  });

  test("keeps lazy children available for enclosing rows pinned to the header or footer", async () => {
    const { workbench, navigation } = setup();
    const page = registerPage(workbench, "details");
    for (const slot of ["header", "content", "footer"] as const) {
      workbench.navigationTrees.registerContribution({
        id: `project.${slot}`,
        owner: project,
        sourceExtensionId: "pstdio",
        declarationIndex: 0,
        slot,
        getSections: () => [{ id: slot, nodes: [{ id: `${slot}-folder`, label: "Folder", collapsible: true }] }],
        getChildren: () => [{ id: `${slot}-child`, label: "Child" }],
      });
    }
    contribute(workbench, { kind: "page", id: "test.page.details", extensionId: "test" }, "content", () => [
      { id: "details", nodes: [{ id: "file", label: "File" }] },
    ]);
    workbench.pageLocations.navigate({ kind: "page", page });
    for (const slot of ["header", "content", "footer"] as const) {
      const node = (await navigation.getSections(slot))
        .flatMap((section) => section.nodes)
        .find((node) => node.id === `${slot}-folder`)!;
      expect(node.pinnedOnly).toBe(true);
      expect((await workbench.navigationTrees.getChildren(node)).map((child) => child.id)).toEqual([`${slot}-child`]);
    }
    workbench.dispose();
  });

  test("publishes destination navigation before enclosing navigation finishes", async () => {
    const { workbench, navigation } = setup();
    const page = registerPage(workbench, "sessions");
    const pending = Promise.withResolvers<[]>();
    workbench.navigationTrees.registerContribution({
      id: "project.files",
      owner: project,
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: () => pending.promise,
    });
    contribute(workbench, { kind: "page", id: "test.page.sessions", extensionId: "test" }, "content", () => [
      { id: "sessions", nodes: [{ id: "session", label: "Session" }] },
    ]);
    workbench.pageLocations.navigate({ kind: "page", page });
    const published: string[][] = [];
    const reading = navigation.getSections("content", undefined, (sections) => published.push(rows(sections)));
    await Bun.sleep(0);
    try {
      expect(published).toContainEqual(["session"]);
    } finally {
      pending.resolve([]);
      await reading;
    }
  });

  test("keeps enclosing rows available only for header and footer placement, and follows inherited levels", async () => {
    const { workbench, navigation } = setup();
    const home = registerPage(workbench, "home");
    const ticket = registerPage(workbench, "ticket", "ticket");
    const child = registerPage(workbench, "child");
    for (const slot of ["header", "content", "footer"] as const)
      contribute(workbench, project, slot, () => [{ id: slot, nodes: [{ id: slot, label: slot }] }]);
    contribute(workbench, { kind: "page", id: "test.page.ticket", extensionId: "test" }, "content", (resource) => [
      { id: "ticket", nodes: [{ id: resource!.id, label: resource!.id }] },
    ]);
    const target = (id: string) => ({ kind: "page" as const, page: ticket, resource: { type: "ticket", id } });

    workbench.pageLocations.navigate(target("one"));
    expect(rows(await navigation.getSections("content"))).toEqual(["one", "pinned:content"]);
    expect(rows(await navigation.getSections("header"))).toEqual(["pinned:header"]);
    expect(rows(await navigation.getSections("footer"))).toEqual(["pinned:footer"]);
    const levelKey = navigation.getReadKey();
    workbench.pageLocations.navigate(target("two"));
    expect(rows(await navigation.getSections("content"))).toEqual(["two", "pinned:content"]);
    expect(navigation.getReadKey()).not.toBe(levelKey);
    workbench.pageLocations.navigate({ kind: "page", page: child, parent: target("two") });
    expect(rows(await navigation.getSections("content"))).toEqual(["two", "pinned:content"]);
    workbench.pageLocations.navigate({ kind: "page", page: home });
    expect(rows(await navigation.getSections("content"))).toEqual(["content"]);
  });

  test("keeps header rows of enclosing levels in nested levels and merges shared section ids", async () => {
    const { workbench, navigation } = setup();
    const tickets = registerPage(workbench, "tickets");
    const ticket = registerPage(workbench, "ticket", "ticket");
    const ticketsOwner = { kind: "page" as const, id: "test.page.tickets", extensionId: "test" };
    contribute(workbench, project, "header", () => [{ id: "search", nodes: [{ id: "search", label: "Search" }] }]);
    contribute(workbench, project, "content", () => [
      { id: "navigation.root", nodes: [{ id: "notes", label: "Notes" }] },
    ]);
    contribute(workbench, ticketsOwner, "header", () => [
      { id: "filters", nodes: [{ id: "filter", label: "Filter" }] },
    ]);
    contribute(workbench, ticketsOwner, "content", () => [
      { id: "board", nodes: [{ id: "all", label: "All tickets" }] },
    ]);
    contribute(workbench, { kind: "page", id: "test.page.ticket", extensionId: "test" }, "content", () => [
      { id: "navigation.root", nodes: [{ id: "files", label: "Files" }] },
    ]);
    workbench.pageLocations.navigate({
      kind: "page",
      page: ticket,
      resource: { type: "ticket", id: "PS-1" },
      parent: { kind: "page", page: tickets },
    });

    expect(rows(await navigation.getSections("header"))).toEqual(["pinned:search", "pinned:filter"]);
    const body = await navigation.getSections("content");
    expect(body.map((section) => section.id)).toEqual(["navigation.root", "board"]);
    expect(rows(body)).toEqual(["files", "pinned:notes", "pinned:all"]);
  });
});
