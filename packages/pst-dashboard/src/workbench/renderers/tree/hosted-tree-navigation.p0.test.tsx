import { expect, test } from "bun:test";
import type { NavigationTargetPage, PageOpenIntent } from "@pstdio/sdk/extensions";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import {
  createWorkbench,
  getWorkbenchRenderers,
  type RegisteredWorkbenchView,
  type TreeViewSection,
  type WorkbenchPanelInstance,
} from "../../model";
import { viewerHostKey } from "../../model/controllers/resource-viewers/viewer-host-continuity";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { resolvePanelMenuRegionState } from "../../shell/panel-menu/panel-menu-placements";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { TestEnvironment } from "../environment.fixture";
import { ViewContent } from "../view-content";
import { installViewPanelPage } from "../view-panel-page.fixture";
import { useTreePresentationState, useTreeViewState } from "./tree-presentation-state";
import { openTreeTab } from "./tree-tab-drop";
import { createTreeNavigator } from "./tree-view";
import { useTreeData } from "./use-tree-data";
import { resolveTreeHostRegion, useTreeNavigationState } from "./use-tree-navigation-state";
import { useTreeSelection } from "./use-tree-selection";

const page = (id: string) => ({ kind: "page" as const, extensionId: "example", id });
const kind = { kind: "resource-kind" as const, extensionId: "example", id: "workspace" };
const file = (path: string) => ({
  type: "workspace",
  id: "project-folder",
  extensionId: "example",
  metadata: { path },
});

// A Files page like pstdio.workspaces: its file view owns a Files tree menu whose rows target documents.
const filesWorkbench = (resourceMenu = false, tabs = false, content?: RegisteredWorkbenchView["content"]) => {
  const w = createWorkbench({ initialSidePanelMode: "attached" });
  w.modes.registerMode({ id: "project", activate() {} });
  w.views.registerView({ id: "file", title: "file", content, body: { kind: "react", render: () => null } });
  w.views.registerView({ id: "home", title: "home", body: { kind: "react", render: () => null } });
  w.views.registerView({
    id: "tree",
    title: "Files",
    body: {
      kind: "tree",
      getReadKey: (ctx) => String(ctx.resource?.metadata?.path),
      getBody: (ctx): TreeViewSection[] => [
        {
          id: "files",
          nodes: [
            {
              id: "src",
              label: "src",
              collapsible: true,
              children: ["src/app.ts", "src/other.ts"].map((path) => ({
                id: path,
                label: path.slice(4),
                selected: ctx.resource?.metadata?.path === path,
                target: { kind: "page" as const, page: page("files"), resource: file(path) },
              })),
            },
          ],
        },
      ],
      getChildren: () => [],
    },
  });
  if (!content)
    w.viewMenus.registerViewMenu({
      id: "files.tree",
      ownerViewId: "file",
      viewId: "tree",
      side: "left",
      purpose: resourceMenu ? "resources" : undefined,
      config: resourceMenu ? { pageId: "files" } : undefined,
    });
  w.pages.registerPage({
    id: "home",
    ref: page("home"),
    path: "",
    modeId: "project",
    main: tabs
      ? { kind: "panels" }
      : { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  w.pages.registerPage({
    id: "files",
    ref: page("files"),
    path: "files",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [kind] },
    document: { metadataKey: "path" },
    params: { focus: { type: "string" } },
    main: { kind: "view", view: { kind: "view", id: "file" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  w.pageLocations.setProject("project");
  w.pageLocations.navigate({ kind: "page", page: page("home") });
  return w;
};

// The selection and row navigation WorkbenchTreeView composes, without its DOM-only chrome.
const MenuTree = (props: {
  workbench: ReturnType<typeof filesWorkbench>;
  placement: WorkbenchPanelInstance;
  capture: (value: {
    activePageId?: string;
    activeNodeId: unknown;
    navigate: ReturnType<typeof createTreeNavigator>;
  }) => void;
}) => {
  const { workbench, placement } = props;
  const { activeLocation, activeResource, hostRegion, owner } = useTreeNavigationState(workbench, placement);
  const { body, childrenByNodeId } = useTreeData(workbench, "tree", {
    resource: placement.resource,
    viewId: placement.viewId,
  });
  const activeNodeId = useTreeSelection(workbench, "tree", {
    sections: body,
    childrenByNodeId,
    activeLocation,
    activeResource,
    selectedNodeId: getWorkbenchRenderers(workbench).getTreeState("tree")?.selectedNodeId,
  });
  props.capture({
    activePageId: activeLocation?.page.id,
    activeNodeId,
    navigate: createTreeNavigator({ workbench, treeViewId: "tree", hostRegion, owner }),
  });
  return null;
};

for (const [region, params] of (["side", "secondary"] as const).flatMap((region) =>
  [undefined, { focus: "special" }].map((params) => [region, params] as const),
))
  test(`a ${region} Files tab reuses documents unless page params are explicit: ${Boolean(params)}`, async () => {
    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    const w = filesWorkbench();
    let renderer: ReactTestRenderer | undefined;
    try {
      await w.navigation.openTarget({ kind: "page", page: page("files"), resource: file("src/app.ts") });
      w.movePanel(w.pages.getContent()!.widgetId, region);
      let tree: Parameters<Parameters<typeof MenuTree>[0]["capture"]>[0] | undefined;
      const originalMenu = w.layout.getLayout().regions[`${region}-left-menu`].widgets[0]!;
      const originalMenuId = originalMenu.widgetId;
      const render = async (menuId = originalMenuId) => {
        const menu = w.layout
          .getLayout()
          .regions[`${region}-left-menu`].widgets.find((item) => item.widgetId === menuId)!;
        const element = (
          <MenuTree workbench={w} placement={toPanelInstance(menu)} capture={(value) => (tree = value)} />
        );
        await act(async () => {
          if (renderer) renderer.update(element);
          else renderer = create(element);
        });
      };
      await render();
      // Main still routes home; the menu follows the previewed document and reveals it.
      expect(w.pages.store.getState().location?.page).toEqual(page("home"));
      expect(tree?.activeNodeId).toBe("src/app.ts");
      expect(getWorkbenchRenderers(w).getTreeState("tree")?.expandedNodeIds).toContain("src");
      await act(async () =>
        tree!.navigate({
          nodeId: "src/other.ts",
          intent: {
            id: "target",
            payload: { kind: "page", page: page("files"), resource: file("src/other.ts"), params },
          },
        }),
      );
      const layout = w.layout.getLayout();
      expect(layout.regions[region].widgets.map((entry) => entry.resource?.metadata?.path)).toEqual(
        params ? ["src/other.ts", "src/app.ts"] : ["src/other.ts"],
      );
      expect(layout.regions[region].widgets[0]?.pageContext?.params).toEqual(params);
      expect(layout.regions.main.widgets).toEqual([]);
      expect(w.pages.store.getState().location?.page).toEqual(page("home"));
      await render();
      expect(tree?.activeNodeId).toBe(params ? "src/app.ts" : "src/other.ts");
      if (params) {
        const menus = w.layout.getLayout().regions[`${region}-left-menu`];
        const activeMenu = menus.widgets.find((item) => item.widgetId === menus.activeWidgetId)!;
        expect(activeMenu.menuOwnerWidgetId).toBe(layout.regions[region].activeWidgetId);
        expect(resolvePanelMenuRegionState(w, `${region}-left-menu`).widgets.map((item) => item.widgetId)).toEqual([
          activeMenu.widgetId,
        ]);
        expect(activeMenu.resource?.metadata?.path).toBe("src/other.ts");
        await render(activeMenu.widgetId);
        expect(tree?.activeNodeId).toBe("src/other.ts");
        await act(async () => {
          w.layout.activatePanel(originalMenu.menuOwnerWidgetId!);
        });
        expect(resolvePanelMenuRegionState(w, `${region}-left-menu`).widgets.map((item) => item.widgetId)).toEqual([
          originalMenuId,
        ]);
        await render();
        expect(tree?.activeNodeId).toBe("src/app.ts");
      }
    } finally {
      await act(async () => renderer?.unmount());
      await w.dispose();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });

for (const region of ["side", "secondary"] as const)
  test(`a Files tree in nested Panels follows its ${region} document`, async () => {
    const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = true;
    const restorePage = installViewPanelPage();
    const panel = (id: string): NonNullable<RegisteredWorkbenchView["content"]> => ({
      extensionId: "example",
      children: [{ kind: "panel", id, side: "left", defaultOpen: true, view: { kind: "view", id } }, { kind: "body" }],
    });
    const w = filesWorkbench(false, false, panel("navigator"));
    let tree: Parameters<Parameters<typeof MenuTree>[0]["capture"]>[0] | undefined;
    w.views.registerView({
      id: "example.view.navigator",
      title: "Navigator",
      content: panel("files"),
      body: { kind: "react", render: () => null },
    });
    w.views.registerView({
      id: "example.view.files",
      title: "Files",
      body: {
        kind: "react",
        render: ({ instance }) => (
          <MenuTree workbench={w} placement={{ ...instance, viewId: "tree" }} capture={(value) => (tree = value)} />
        ),
      },
    });
    let renderer: ReactTestRenderer | undefined;
    const paths = () => w.layout.getLayout().regions[region].widgets.map((entry) => entry.resource?.metadata?.path);
    try {
      await w.navigation.openTarget({ kind: "page", page: page("files"), resource: file("src/app.ts") });
      w.movePanel(w.pages.getContent()!.widgetId, region);
      await act(async () => {
        renderer = create(
          <WorkbenchThemeProvider>
            <TestEnvironment>
              <ViewContent
                binding={getWorkbenchRenderers(w).getRenderer("file")!}
                input={{
                  workbench: w,
                  panel: { id: "file", title: "File", region, rendererId: "file" },
                  instance: toPanelInstance(w.layout.getLayout().regions[region].widgets[0]!),
                  refresh() {},
                }}
              />
            </TestEnvironment>
          </WorkbenchThemeProvider>,
        );
      });
      expect(tree?.activeNodeId).toBe("src/app.ts");
      await act(async () =>
        tree!.navigate({
          nodeId: "src/other.ts",
          intent: { id: "target", payload: { kind: "page", page: page("files"), resource: file("src/other.ts") } },
        }),
      );
      expect(paths()).toEqual(["src/other.ts"]);
      expect(w.pages.store.getState().location?.page).toEqual(page("home"));
    } finally {
      await act(async () => renderer?.unmount());
      await w.dispose();
      restorePage();
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });

const openFolder = async (w: ReturnType<typeof filesWorkbench>, open: PageOpenIntent = "pin") => {
  w.pages.registerPage({
    id: "folder",
    ref: page("folder"),
    path: "folder",
    modeId: "project",
    parentId: "home",
    resource: { kinds: [kind] },
    document: { metadataKey: "path" },
    params: {
      "workspace-view": { type: "string", default: "folder", values: ["folder"] },
      focus: { type: "string" },
    },
    main: { kind: "panels", landing: "files" },
    slots: [
      {
        id: "files",
        region: "main",
        item: { kind: "view", view: { kind: "view", id: "file" }, presence: "open" },
      },
    ],
  });
  await w.navigation.openTarget({
    kind: "page",
    page: page("folder"),
    region: "side",
    open,
    resource: { type: "workspace", id: "project-folder", extensionId: "example" },
  });
  const owner = w.layout.getLayout().regions.side.widgets[0]!;
  const navigate = createTreeNavigator({ workbench: w, treeViewId: "tree", hostRegion: "side", owner });
  const openFile = (
    target: NavigationTargetPage = { kind: "page", page: page("folder"), resource: file("src/app.ts") },
  ) =>
    act(async () =>
      navigate({
        nodeId: "src/app.ts",
        intent: { id: "target", payload: target },
      }),
    );
  return { owner, openFile };
};

for (const source of ["home", "folder", "side"] as const)
  test(`dropping a folder document into Main preserves its tray and viewer (${source})`, async () => {
    const w = filesWorkbench(false, true);
    try {
      const { openFile } = await openFolder(w);
      if (source === "folder")
        await w.navigation.openTarget({
          kind: "page",
          page: page("folder"),
          resource: { type: "workspace", id: "project-folder", extensionId: "example" },
        });
      else await openTreeTab(w, { kind: "page", page: page("files"), resource: file("existing.ts") }, "main");
      if (source === "side") await openFile();
      const before = w.layout.getLayout();
      const location = w.pages.store.getState().location;
      const side = before.regions.side.widgets[0]!;
      const host = source === "side" ? viewerHostKey(w, side.widgetId) : undefined;
      await openTreeTab(
        w,
        {
          kind: "page",
          page: page("folder"),
          resource: file("src/app.ts"),
          position: { line: 3 },
          params: { focus: "retained" },
        },
        "main",
      );
      const main = w.layout.getLayout().regions.main.widgets;
      expect(w.pages.store.getState().location).toEqual(location);
      expect(main).toHaveLength(before.regions.main.widgets.length + 1);
      for (const previous of before.regions.main.widgets)
        expect(main.find((item) => item.widgetId === previous.widgetId)).toEqual(previous);
      const document = main.find((item) => item.resource?.metadata?.path === "src/app.ts")!;
      expect(document).toMatchObject({
        resource: file("src/app.ts"),
        tabRetention: "persistent",
        position: { line: 3 },
        pageContext: { page: page("folder"), params: { focus: "retained" } },
      });
      if (source === "side") {
        if (!host) throw new Error("Expected the Side document's live viewer host");
        expect(w.layout.getLayout().regions.side.widgets).toHaveLength(0);
        expect(viewerHostKey(w, document.widgetId)).toBe(host);
      }
      const opened = Promise.withResolvers<void>();
      const subscription = w.navigation.onDidOpenTarget(() => opened.resolve());
      try {
        createTreeNavigator({
          workbench: w,
          treeViewId: "tree",
          hostRegion: "main",
          owner: document,
          onOpenResourceError: opened.reject,
        })({
          nodeId: "src/other.ts",
          intent: { id: "target", payload: { kind: "page", page: page("folder"), resource: file("src/other.ts") } },
        });
        await opened.promise;
      } finally {
        subscription.dispose();
      }
      expect(w.pages.store.getState().location).toEqual(location);
      expect(w.layout.getLayout().regions.main.widgets).toHaveLength(main.length);
      expect(
        w.layout.getLayout().regions.main.widgets.find((item) => item.widgetId === document.widgetId),
      ).toMatchObject({
        resource: file("src/other.ts"),
        tabRetention: "persistent",
        pageContext: document.pageContext,
      });
    } finally {
      await w.dispose();
    }
  });

test("dropping a whole folder into Main keeps full-page navigation", async () => {
  const w = filesWorkbench(false, true);
  try {
    await openFolder(w);
    await openTreeTab(
      w,
      {
        kind: "page",
        page: page("folder"),
        resource: { type: "workspace", id: "project-folder", extensionId: "example" },
      },
      "main",
    );
    expect(w.pages.store.getState().activePageId).toBe("folder");
    expect(w.pages.store.getState().location?.resource?.metadata?.path).toBeUndefined();
  } finally {
    await w.dispose();
  }
});

test("a pinned folder opens a file from its tree in the same tab", async () => {
  const w = filesWorkbench();
  try {
    const { owner, openFile } = await openFolder(w);
    await openFile();
    const side = w.layout.getLayout().regions.side.widgets;
    expect(side).toHaveLength(1);
    expect(side[0]).toMatchObject({
      widgetId: owner.widgetId,
      resource: file("src/app.ts"),
      tabRetention: "persistent",
      pageContext: { page: page("folder") },
    });
    expect(w.pages.store.getState().location?.page).toEqual(page("home"));
  } finally {
    await w.dispose();
  }
});

test("switching a folder preview to an already open file keeps the folder page context", async () => {
  const w = filesWorkbench();
  try {
    await w.navigation.openTarget({ kind: "page", page: page("files"), resource: file("src/app.ts") });
    const { openFile } = await openFolder(w);
    await openFile();
    const layout = w.layout.getLayout();
    expect(layout.regions.side.widgets).toHaveLength(1);
    expect(layout.regions.side.widgets[0]).toMatchObject({
      resource: file("src/app.ts"),
      tabRetention: "persistent",
      pageContext: { page: page("folder") },
    });
    expect(w.pages.store.getState().location?.page).toEqual(page("home"));
  } finally {
    await w.dispose();
  }
});

test("switching an unpinned folder to a file preview leaves the tab unpinned", async () => {
  const w = filesWorkbench();
  try {
    await w.navigation.openTarget({
      kind: "page",
      page: page("files"),
      resource: file("src/app.ts"),
      region: "secondary",
      open: "preview",
    });
    const { openFile } = await openFolder(w, "preview");
    await openFile();
    const layout = w.layout.getLayout();
    expect(layout.regions.side.widgets).toHaveLength(1);
    expect(layout.regions.side.widgets[0]).toMatchObject({
      resource: file("src/app.ts"),
      tabRetention: "preview",
      pageContext: { page: page("folder") },
    });
    expect(layout.regions.secondary.widgets).toHaveLength(0);
  } finally {
    await w.dispose();
  }
});

test("a folder tree still opens a same-workspace page link without a file selection", async () => {
  const w = filesWorkbench();
  try {
    const { openFile } = await openFolder(w);
    const { metadata: _metadata, ...workspace } = file("src/app.ts");
    await openFile({ kind: "page", page: page("files"), resource: workspace });
    const side = w.layout.getLayout().regions.side.widgets;
    expect(side).toHaveLength(1);
    expect(side[0]?.pageContext?.page).toEqual(page("files"));
  } finally {
    await w.dispose();
  }
});

test("a sibling document page using the same view keeps its own route", async () => {
  const w = filesWorkbench();
  try {
    const { openFile } = await openFolder(w);
    w.pages.registerPage({
      ...w.pages.getPage("files")!,
      id: "reference",
      ref: page("reference"),
      path: "reference",
    });
    await openFile({ kind: "page", page: page("reference"), resource: file("src/app.ts") });
    const side = w.layout.getLayout().regions.side.widgets;
    expect(side).toHaveLength(2);
    expect(side.find((widget) => widget.resource?.metadata?.path === "src/app.ts")?.pageContext?.page).toEqual(
      page("reference"),
    );
  } finally {
    await w.dispose();
  }
});

test("a folder tree follows document pages in their owning mode", async () => {
  const w = filesWorkbench();
  try {
    const { openFile } = await openFolder(w);
    w.modes.registerMode({ id: "other", activate() {} });
    w.pages.registerPage({
      ...w.pages.getPage("home")!,
      id: "other-home",
      ref: page("other-home"),
      path: "other",
      modeId: "other",
    });
    w.pages.registerPage({
      ...w.pages.getPage("files")!,
      id: "other-files",
      ref: page("other-files"),
      path: "other-files",
      modeId: "other",
      parentId: "other-home",
    });
    await openFile({ kind: "page", page: page("other-files"), resource: file("src/app.ts") });
    expect(w.modes.getActiveModeId()).toBe("other");
    expect(w.pages.store.getState().location?.page).toEqual(page("other-files"));
  } finally {
    await w.dispose();
  }
});

test("a Files menu on a page in Main keeps the routed location", async () => {
  const w = filesWorkbench();
  await w.navigation.openTarget({ kind: "page", page: page("files"), resource: file("src/app.ts") });
  const layout = w.layout.getLayout();
  const menu = layout.regions["main-left-menu"].widgets[0];
  expect(menu).toBeDefined();
  expect(resolveTreeHostRegion(layout, menu!.widgetId)).toBe("main-left-menu");
  await w.dispose();
});

test("a resource tree in another page's preview uses its semantic resource page", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = filesWorkbench(true);
  w.layout.registerPanel({
    id: "timeline-preview",
    title: "Preview",
    rendererId: "file",
    region: "side",
    panelMenus: w.viewMenus.definitionsFor("file", "timeline-preview"),
  });
  w.layout.openWidget("timeline-preview", {
    viewId: "file",
    resource: file("src/app.ts"),
    pageContext: { page: page("home") },
  });
  const menu = w.layout.getLayout().regions["side-left-menu"].widgets[0]!;
  let result: Parameters<Parameters<typeof MenuTree>[0]["capture"]>[0] | undefined;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <MenuTree
          workbench={w}
          placement={toPanelInstance(menu)}
          capture={(value) => {
            result = value;
          }}
        />,
      );
    });
    expect(result?.activePageId).toBe("files");
    expect(w.pages.store.getState().location?.page).toEqual(page("home"));
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a new resource tree scope displays declared node defaults without default sections", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = createWorkbench();
  w.views.registerView({
    id: "default-tree",
    title: "Files",
    body: { kind: "tree", defaultExpandedNodeIds: ["src"], getBody: () => [], getChildren: () => [] },
  });
  let expanded: string[] = [];
  const Probe = () => {
    expanded = useTreeViewState(w, "default-tree", file("src/app.ts"), undefined, false).treeState.expandedNodeIds;
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Probe />);
    });
    expect(expanded).toEqual(["src"]);
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("resource navigation presentation survives transfer from project navigation to a tab menu", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = filesWorkbench(true);
  w.views.registerView({
    id: "project-tree",
    title: "Project navigation",
    body: { kind: "tree", getBody: () => [], getChildren: () => [] },
  });
  w.navigationTrees.registerContribution({
    id: "files.nav",
    owner: { kind: "page", id: "files", extensionId: "example" },
    sourceExtensionId: "example",
    declarationIndex: 0,
    viewId: "tree",
  });
  await w.navigation.openTarget({ kind: "page", page: page("files"), resource: file("src/app.ts") });
  let current!: ReturnType<typeof useTreeViewState>;
  const Probe = (props: { placement?: WorkbenchPanelInstance }) => {
    current = useTreeViewState(
      w,
      props.placement ? "tree" : "project-tree",
      props.placement?.resource,
      props.placement,
      !props.placement,
    );
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Probe />);
    });
    const scope = current.stateScope;
    expect(scope).toBeDefined();
    await act(async () => {
      getWorkbenchRenderers(w).setNodeExpanded("project-tree", "src", true, scope);
      getWorkbenchRenderers(w).setSelectedNode("project-tree", "src/app.ts", scope);
      current.presentation.update({ filter: "app", scrollTop: 120 });
    });
    await act(async () => {
      renderer!.unmount();
      await w.movePanel(w.pages.getContent()!.widgetId, "side");
    });
    const menu = w.layout.getLayout().regions["side-left-menu"].widgets[0]!;
    await act(async () => {
      renderer = create(<Probe placement={toPanelInstance(menu)} />);
    });
    expect(current.stateScope).toBe(scope);
    expect(current.treeState).toMatchObject({ expandedNodeIds: ["src"], selectedNodeId: "src/app.ts" });
    expect(current.presentation).toMatchObject({ filter: "app", scrollTop: 120 });
    expect(w.pages.store.getState().location?.page).toEqual(page("home"));
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a resource-scoped navigation tree reflects the host's loading state", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = filesWorkbench(true);
  let current!: ReturnType<typeof useTreeViewState>;
  const Probe = () => {
    current = useTreeViewState(w, "tree", file("src/app.ts"), undefined, true);
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(<Probe />);
    });
    expect(current.stateScope).toBeDefined();
    await act(async () => w.treeViews.setLoading("tree", true));
    expect(current.treeState.loading).toBe(true);
    await act(async () => w.treeViews.setLoading("tree", false));
    expect(current.treeState.loading).toBe(false);
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("tree presentation keeps live drafts while expiring old closed-resource filters", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = filesWorkbench();
  let live!: ReturnType<typeof useTreePresentationState>, history!: ReturnType<typeof useTreePresentationState>;
  const Probe = ({ id, active = false }: { id: string; active?: boolean }) => {
    const value = useTreePresentationState(w, id);
    if (active) live = value;
    else history = value;
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <>
          <Probe id="live" active />
          <Probe id="old" />
        </>,
      );
    });
    await act(async () => {
      live.update({ filter: "keep live", scrollTop: 120 });
      history.update({ filter: "old closed" });
    });
    for (let i = 0; i < 300; i++) {
      await act(async () =>
        renderer!.update(
          <>
            <Probe id="live" active />
            <Probe id={`closed-${i}`} />
          </>,
        ),
      );
      await act(async () => history.update({ filter: `filter-${i}` }));
    }
    expect(live).toMatchObject({ filter: "keep live", scrollTop: 120 });
    await act(async () =>
      renderer!.update(
        <>
          <Probe id="live" active />
          <Probe id="closed-298" />
        </>,
      ),
    );
    expect(history.filter).toBe("filter-298");
    await act(async () =>
      renderer!.update(
        <>
          <Probe id="live" active />
          <Probe id="old" />
        </>,
      ),
    );
    expect(history.filter).toBe("");
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("browsing Sessions highlights the same navigation row regardless of what stays open in Main", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const w = filesWorkbench();
  const conversation = { type: "session", id: "current", extensionId: "example" };
  const sections: TreeViewSection[] = [
    {
      id: "pinned",
      nodes: ["home", "extensions", "sessions"].map((id) => ({
        id,
        label: id,
        target: { kind: "page", page: page(id) },
      })),
    },
    { id: "conversations", nodes: [{ id: "current", label: "Current", resource: conversation }] },
  ];
  let active: unknown;
  let scope: string | undefined;
  const Probe = () => {
    const state = useTreeViewState(w, "tree", undefined, undefined, true);
    scope = state.stateScope;
    active = useTreeSelection(w, "tree", { ...state, sections, childrenByNodeId: {} }, state.stateScope);
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    for (const id of ["extensions", "sessions"]) {
      w.pages.registerPage({ ...w.pages.getPage("home")!, id, ref: page(id), path: id });
    }
    w.pages.registerPage({
      ...w.pages.getPage("home")!,
      id: "conversation",
      ref: page("conversation"),
      path: "conversation",
      parentId: "sessions",
      resource: { kinds: [{ ...kind, id: "session" }] },
    });
    w.navigationTrees.registerContribution({
      id: "sessions.list",
      owner: { kind: "page", id: "sessions", extensionId: "example" },
      sourceExtensionId: "example",
      declarationIndex: 0,
      slot: "content",
      getSections: () => [],
    });
    const navigate = createTreeNavigator({ workbench: w, treeViewId: "tree", isSidenav: true });
    await act(async () => {
      renderer = create(<Probe />);
    });
    const browseSessions = () =>
      act(async () => {
        navigate({ nodeId: "sessions", intent: { id: "target", payload: { kind: "page", page: page("sessions") } } });
      });
    for (const id of ["home", "extensions"]) {
      await act(async () => {
        w.pageLocations.navigate({ kind: "page", page: page(id) });
      });
      expect(active).toBe(id);
      await browseSessions();
      expect(w.pages.store.getState().location?.page).toEqual(page(id));
      expect(active).toBe("sessions");
    }
    await act(async () => {
      w.pageLocations.navigate({ kind: "page", page: page("conversation"), resource: conversation });
    });
    expect(active).toBe("current");
    await act(async () => w.pages.setNavigationLocation(null));
    await browseSessions();
    expect(active).toBe("current");
    const trees = getWorkbenchRenderers(w);
    const sessionsScope = scope;
    expect(sessionsScope).toBeDefined();
    expect(trees.getTreeState("tree", sessionsScope).expandedSectionIds).toContain("conversations");
    await act(async () => trees.setSectionExpanded("tree", "conversations", false, sessionsScope));
    await act(async () => {
      await w.pageLocations.navigate({ kind: "page", page: page("home") });
    });
    expect(active).toBe("home");
    await act(async () => {
      w.pageLocations.navigate({ kind: "page", page: page("conversation"), resource: conversation });
    });
    expect(active).toBe("current");
    expect(trees.getTreeState("tree", sessionsScope).expandedSectionIds).not.toContain("conversations");
  } finally {
    await act(async () => renderer?.unmount());
    await w.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
