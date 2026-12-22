import { describe, expect, mock, test } from "bun:test";
import { Box } from "@chakra-ui/react";
import { TreeRowTags } from "@pstdio/ui";
import { DiffBubble } from "@pstdio/ui/diff";
import { createWorkbench, type ResourceRef, resourceContextMenuPath, type TreeNode } from "../../model";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { resolveTreeListSelection, toTreeListSection } from "./tree-list-adapter";

test("section creation menus keep the inline input bound to their section and workspace", () => {
  const workbench = createWorkbench();
  const requests: unknown[] = [];
  const resource = { type: "workspace", id: "folder" };
  const section = toTreeListSection(
    {
      id: "files",
      nodes: [],
      actions: [
        {
          id: "create-file",
          label: "New file",
          params: { name: { type: "text", required: true } },
          inlineInput: { field: "name", placement: "child" },
          run: () => {},
        },
      ],
    },
    {},
    { workbench, resource, onRequestParams: (request) => requests.push(request) },
  );
  expect(section.contextMenuItems?.map((action) => action.label)).toEqual(["New file"]);
  section.contextMenuItems?.[0]?.onAction?.();
  expect(requests).toMatchObject([
    { sectionId: "files", request: { context: { resource } }, inlineInput: { field: "name" } },
  ]);
});

test("resource rows retain gesture-dependent actions through menu adaptation", () => {
  const workbench = createWorkbench();
  let calls = 0;
  workbench.commands.registerCommand(
    { id: "note.copy", label: "Copy", copyResultToClipboard: true },
    {
      execute() {
        calls++;
      },
    },
  );
  workbench.layout.registerMenuItem(resourceContextMenuPath("note"), { commandId: "note.copy" });
  const section = toTreeListSection(
    { id: "notes", nodes: [{ id: "a", label: "A", resource: { type: "note", id: "a" } }] },
    {},
    { workbench },
  );
  const action = section.nodes[0]?.contextMenuItems?.[0];
  expect(action?.runOnSelect).toBe(true);
  action?.onAction?.();
  expect(calls).toBe(1);
  workbench.dispose();
});

test("Sidenav and widget menus copy the clicked resource without changing the open page", async () => {
  const home = { kind: "page", id: "home", extensionId: "example" } as const;
  const document = { ...home, id: "document" };
  const workbench = createWorkbench({ defaultPage: home });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.views.registerView({
    id: "content",
    title: "Content",
    body: { kind: "react", render: () => null },
  });
  for (const page of [home, document]) {
    workbench.pages.registerPage({
      id: page.id,
      ref: page,
      title: page.id,
      path: page.id,
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "content" }, cardinality: "one" },
      slots: [],
      ...(page === document
        ? {
            parentId: home.id,
            resource: { kinds: [{ kind: "resource-kind", id: "note" }] },
            document: { metadataKey: "path" },
          }
        : {}),
    });
  }
  workbench.pageLocations.switchProject("project");

  const writeText = mock(async (_text: string) => undefined);
  const location = Object.getOwnPropertyDescriptor(globalThis, "location");
  const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(globalThis, "location", {
    configurable: true,
    value: new URL("https://studio.example/projects/project/home"),
  });
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  try {
    const destination = { type: "note", id: "draft", metadata: { path: "notes/draft.md" } };
    const section = toTreeListSection(
      {
        id: "navigation",
        nodes: [
          { id: "document", label: "Draft", target: { kind: "page", page: document, resource: destination } },
          { id: "site", label: "Docs", target: { kind: "href", href: "https://docs.example/guide" } },
          { id: "command", label: "New", target: { kind: "command", commandId: "new" } },
        ],
      },
      {},
      { workbench, isSidenav: true },
    );
    const [documentRow, siteRow, commandRow] = section.nodes;
    const copyLink = documentRow?.contextMenuItems?.find((item) => item.label === "Copy link");
    expect(copyLink?.runOnSelect).toBe(true);
    copyLink?.onAction?.();
    const copied = new URL(writeText.mock.calls[0]![0]);
    expect(copied.origin).toBe("https://studio.example");
    expect(copied.pathname).toBe("/projects/project/extensions/example/document");
    expect(copied.searchParams.get("document")).toBe("notes/draft.md");
    expect(copied.searchParams.get("resource")).toContain("draft");
    expect(workbench.pages.store.getState().location?.page).toEqual(home);

    const widget = toTreeListSection(
      {
        id: "history",
        nodes: [
          {
            id: "draft",
            label: "Draft",
            resource: destination,
            target: { kind: "page", page: document, resource: destination },
          },
        ],
      },
      {},
      { workbench },
    );
    widget.nodes[0]?.contextMenuItems?.find((item) => item.label === "Copy link")?.onAction?.();
    expect(writeText.mock.calls[1]?.[0]).toBe(copied.href);
    expect(workbench.pages.store.getState().location?.page).toEqual(home);

    siteRow?.contextMenuItems?.find((item) => item.label === "Copy link")?.onAction?.();
    expect(writeText).toHaveBeenLastCalledWith("https://docs.example/guide");
    expect(commandRow?.contextMenuItems).toBeUndefined();
  } finally {
    if (location) Object.defineProperty(globalThis, "location", location);
    else Reflect.deleteProperty(globalThis, "location");
    if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
    else Reflect.deleteProperty(navigator, "clipboard");
    await workbench.dispose();
  }
});

test("offscreen resource rows defer menu resolution until requested", () => {
  const workbench = createWorkbench();
  let availabilityReads = 0;
  workbench.commands.registerCommand(
    { id: "note.rename", label: "Rename" },
    {
      execute() {},
      isVisible() {
        availabilityReads++;
        return true;
      },
    },
  );
  workbench.layout.registerMenuItem(resourceContextMenuPath("note"), { commandId: "note.rename" });
  const section = toTreeListSection(
    {
      id: "notes",
      nodes: Array.from({ length: 1_000 }, (_, index) => ({
        id: String(index),
        label: `Note ${index}`,
        resource: { type: "note", id: String(index) },
        menuPath: resourceContextMenuPath("note"),
      })),
    },
    {},
    { workbench },
  );
  expect(availabilityReads).toBe(0);
  const items = section.nodes[0]?.contextMenuItems;
  expect(items?.map((item) => item.label)).toEqual(["Rename"]);
  expect(section.nodes[0]?.menuItems).toEqual(items);
  expect(availabilityReads).toBe(1);
});

test("a navigation-specific menu supplements the resource's registered actions", () => {
  const workbench = createWorkbench();
  workbench.commands.registerCommand({ id: "note.rename", label: "Rename" }, { execute() {} });
  workbench.layout.registerMenuItem(resourceContextMenuPath("note"), { commandId: "note.rename" });
  const section = toTreeListSection(
    { id: "notes", nodes: [{ id: "b", label: "B", resource: { type: "note", id: "b" }, contextMenuPath: ["custom"] }] },
    {},
    { workbench },
  );
  expect(section.nodes[0]?.contextMenuItems?.map((item) => item.label)).toEqual(["Rename"]);
});

describe("resolveTreeListSelection", () => {
  test("follows a page target's resource when another view changes the route", () => {
    const page = { kind: "page", id: "notes", extensionId: "author.notes" } as const;
    const resource = { type: "note", id: "field" };
    expect(
      resolveTreeListSelection({
        sections: [
          {
            id: "notes",
            nodes: [
              { id: "all", label: "All notes", target: { kind: "page", page: { ...page, id: "all" } } },
              { id: "field", label: "Field notes", target: { kind: "page", page, resource } },
            ],
          },
        ],
        childrenByNodeId: {},
        activeLocation: { page, resource },
        activeResource: resource,
        selectedNodeId: "all",
      }),
    ).toBe("field");
  });
  test("selects one nested section instead of every node with the same resource", () => {
    const resource = {
      type: "markdown",
      id: "guide",
    } satisfies ResourceRef;
    const sections = [
      {
        id: "files",
        nodes: [
          {
            id: "guide",
            label: "guide.md",
            resource,
            children: [
              { id: "intro", label: "Intro", resource },
              { id: "details", label: "Details", resource },
            ],
          },
        ],
      },
    ];
    expect(
      resolveTreeListSelection({
        sections,
        childrenByNodeId: {},
        activeResource: resource,
        selectedNodeId: "details",
      }),
    ).toBe("details");
  });
  test("keeps an explicit selected row when it has no resource identity", () => {
    const activeResource = {
      type: "ticket",
      id: "ticket-1",
    } satisfies ResourceRef;
    expect(
      resolveTreeListSelection({
        sections: [{ id: "ticket", nodes: [{ id: "__ticket__", label: "PS-1 Ticket" }] }],
        childrenByNodeId: {},
        activeResource,
        selectedNodeId: "__ticket__",
      }),
    ).toBe("__ticket__");
  });
});
describe("toTreeListSection", () => {
  test("maps navigation targets and resources onto navigable tree rows", () => {
    const workbench = createWorkbench();
    const ticketsResource = {
      type: "dashboard-view",
      id: "tickets",
      label: "Tickets",
    } satisfies ResourceRef;
    const nodes = [
      {
        id: "search",
        label: "Search",
        target: { kind: "command" as const, commandId: "workbench.toggleCommandPalette" },
      },
      {
        id: "tickets",
        label: "Tickets",
        resource: ticketsResource,
      },
    ];
    const section = toTreeListSection({ id: "primary", nodes }, {}, { workbench });
    expect(section.nodes[0]).toMatchObject({
      isNavigable: true,
      navigationIntent: {
        id: "target",
        payload: { kind: "command", commandId: "workbench.toggleCommandPalette" },
      },
    });
    expect(section.nodes[1]).toMatchObject({
      isNavigable: true,
      navigationIntent: {
        id: "resource",
        payload: ticketsResource,
      },
    });
  });
  test("adds resource context menu items to resource target tree rows", async () => {
    const workbench = createWorkbench();
    const requestParams = mock();
    const execute = mock();
    const workspace = {
      type: "workspace",
      id: "ws-1",
      label: "WS-1",
    } satisfies ResourceRef;
    workbench.context.set("workbench.resource.type", "ticket");
    workbench.commands.registerCommand(
      {
        id: "workspace.review",
        label: "Run review",
        params: {
          harness: { type: "harness", label: "Harness" },
        },
      },
      { execute },
    );
    workbench.layout.registerMenuItem(resourceContextMenuPath("workspace"), {
      commandId: "workspace.review",
      when: 'workbench.resource.type == "workspace"',
    });
    const section = toTreeListSection(
      {
        id: "primary",
        nodes: [
          {
            id: "workspace-ws-1",
            label: "WS-1",
            resource: workspace,
          },
        ],
      },
      {},
      { workbench, onRequestParams: requestParams },
    );
    const [action] = section.nodes[0]?.contextMenuItems ?? [];
    expect(action?.label).toBe("Run review");
    action?.onAction?.();
    expect(requestParams).toHaveBeenCalledWith(
      expect.objectContaining({
        request: expect.objectContaining({
          context: expect.objectContaining({ resource: workspace }),
        }),
      }),
    );
    const request = requestParams.mock.calls[0]?.[0];
    await request?.run({ harness: { harnessId: "codex" } });
    expect(execute).toHaveBeenCalledWith(
      { harness: { harnessId: "codex" } },
      expect.objectContaining({ resource: workspace }),
    );
  });
  test("uses the same action set for row overflow and right-click menus", () => {
    const workbench = createWorkbench();
    const workspace = {
      type: "workspace",
      id: "ws-1",
      label: "WS-1",
    } satisfies ResourceRef;
    workbench.commands.registerCommand(
      { id: "workspace.archive", label: "Archive workspace" },
      { execute: () => undefined },
    );
    workbench.layout.registerMenuItem(resourceContextMenuPath("workspace"), {
      commandId: "workspace.archive",
      group: "kernel",
    });
    const section = toTreeListSection(
      {
        id: "primary",
        nodes: [
          {
            id: "workspace-ws-1",
            label: "WS-1",
            menuPath: resourceContextMenuPath("workspace"),
            contextMenuActions: [{ id: "review", label: "Run review", icon: "Search" }],
            resource: workspace,
          },
        ],
      },
      {},
      { workbench },
    );
    const overflowLabels = section.nodes[0]?.menuItems?.map((item) => item.label);
    const contextLabels = section.nodes[0]?.contextMenuItems?.map((item) => item.label);
    expect(overflowLabels).toEqual(["Archive workspace", "Run review"]);
    expect(contextLabels).toEqual(overflowLabels);
    expect(section.nodes[0]?.menuItems?.[0]?.group).toBeDefined();
  });
  test("keeps a loading section in place with placeholder rows until its entries arrive", () => {
    const workbench = createWorkbench();
    const section = toTreeListSection(
      { id: "sessions", label: "Sessions", loading: true, emptyState: { title: "No sessions yet" }, nodes: [] },
      {},
      { workbench },
    );
    expect(section.nodes).toEqual([]);
    expect(section.emptyState).toBeDefined();
  });
  test("maps section empty states to disabled empty-state rows", () => {
    const workbench = createWorkbench();
    const section = toTreeListSection(
      {
        id: "files",
        label: "Files",
        emptyState: { title: "No files", description: "Create a file.", icon: "FileText" },
        nodes: [],
      },
      {},
      { workbench },
    );
    expect("emptyState" in section).toBe(false);
    expect(section.nodes).toHaveLength(1);
    expect(section.nodes[0]).toMatchObject({
      id: "files:empty",
      label: "No files",
      description: "Create a file.",
      disabled: true,
      rowVariant: "empty-state",
    });
    expect(section.nodes[0]?.icon).toBeDefined();
  });
});
describe("toTreeListSection end content", () => {
  test("shows a row's tags before its count badge", () => {
    const workbench = createWorkbench();
    const tags = [
      { id: "eu", label: "EU", color: "blue" },
      { id: "draft", label: "Draft" },
    ];
    const section = toTreeListSection(
      {
        id: "rulebooks",
        nodes: [
          { id: "apparel", label: "Apparel", tags, badge: { label: "3", color: "red" } },
          { id: "shoes", label: "Shoes", tags: [] },
        ],
      },
      {},
      { workbench },
    );
    expect(section.nodes[0]?.endContent).toMatchObject({ type: TreeRowTags, props: { tags, badge: { label: "3" } } });
    expect(section.nodes[1]?.endContent).toBeUndefined();
  });
  test("preserves explicit and diff end content on menu-backed tree rows", () => {
    const workbench = createWorkbench();
    const explicitEndContent = <Box data-testid="custom-end-content" />;
    const workspace = {
      type: "workspace",
      id: "ws-1",
      label: "WS-1",
      metadata: { diffAdditions: 7, diffDeletions: 2 },
    } satisfies ResourceRef;
    workbench.commands.registerCommand({ id: "workspace.open", label: "Open workspace" }, { execute: () => undefined });
    workbench.layout.registerMenuItem(resourceContextMenuPath("workspace"), { commandId: "workspace.open" });
    const section = toTreeListSection(
      {
        id: "primary",
        nodes: [
          {
            id: "explicit",
            label: "Explicit",
            menuPath: resourceContextMenuPath("workspace"),
            endContent: explicitEndContent,
          },
          {
            id: "workspace-ws-1",
            label: "WS-1",
            menuPath: resourceContextMenuPath("workspace"),
            resource: workspace,
          },
        ],
      },
      {},
      { workbench },
    );
    expect(section.nodes[0]?.endContent).toBe(explicitEndContent);
    expect(section.nodes[1]?.endContent).toMatchObject({
      type: DiffBubble,
      props: { additions: 7, deletions: 2 },
    });
  });
  test("preserves explicit end content", () => {
    const workbench = createWorkbench();
    const explicitEndContent = <Box data-testid="custom-end-content" />;
    workbench.commands.registerCommand({ id: "project.search", label: "Search project" }, { execute: () => undefined });
    const section = toTreeListSection(
      {
        id: "primary",
        nodes: [{ id: "search", label: "Search", commandId: "project.search", endContent: explicitEndContent }],
      },
      {},
      { workbench },
    );
    expect(section.nodes[0]?.endContent).toMatchObject({ props: { children: explicitEndContent } });
  });
});

test("resource rows display the owner's state icon with its label as accessible name and tooltip", () => {
  const workbench = createWorkbench();
  const section = toTreeListSection(
    {
      id: "publications",
      nodes: [
        {
          id: "one",
          label: "Release notes",
          icon: "file-text",
          resource: {
            type: "publication",
            id: "one",
            icon: "book-open",
            iconColor: "fg.success",
            iconLabel: "Published",
          },
        },
      ],
    },
    {},
    { workbench },
  );
  const row = section.nodes[0]!;
  expect(row.iconColor).toBe("fg.success");
  expect(row.icon).toMatchObject({
    props: {
      content: "Published",
      children: { props: { children: { props: { name: "book-open", "aria-label": "Published", role: "img" } } } },
    },
  });
  workbench.dispose();
});

test("a row's right-click menu offers its inline actions without adding them to its overflow menu", () => {
  const workbench = createWorkbench();
  const section = toTreeListSection(
    {
      id: "notes",
      nodes: [
        {
          id: "notes",
          label: "Notes",
          menuPath: ["custom"],
          actions: [
            { id: "create", label: "New note", run: () => {} },
            { id: "create-folder", label: "New folder", run: () => {} },
          ],
        },
      ],
    },
    {},
    { workbench },
  );
  expect(section.nodes[0]?.contextMenuItems?.map((item) => item.label)).toEqual(["New note", "New folder"]);
  expect(section.nodes[0]?.menuItems).toBeUndefined();
});

test("a row whose target can open in Side offers Open in side panel", async () => {
  const workbench = createWorkbench();
  const opened: unknown[] = [];
  workbench.navigation.openTarget = async (target) => {
    opened.push(target);
    return [];
  };
  const panel = { kind: "shell-placement" as const, id: "conversation" };
  const section = toTreeListSection(
    { id: "pages", nodes: [{ id: "page", label: "Page", target: { kind: "panel", panel } }] },
    {},
    { workbench },
  );
  const item = section.nodes[0]?.contextMenuItems?.find((entry) => entry.label === "Open in side panel");
  item?.onAction?.();
  await Promise.resolve();
  expect(opened).toEqual([{ kind: "panel", panel, region: "side" }]);
});

test("a retained row keeps its actions when its destination page is removed", async () => {
  const { w: workbench } = createResourceViewerFixture({ sideCanOpen: true });
  const files = viewerPage("files");
  const registration = workbench.pages.registerPage({
    ...workbench.pages.getPage("reader")!,
    id: "files",
    path: "files",
    ref: files,
  });
  try {
    const row = () =>
      toTreeListSection(
        {
          id: "navigation",
          nodes: [
            {
              id: "files",
              label: "Files",
              target: { kind: "page", page: files, resource: viewerResource("workspace") },
              actions: [{ id: "details", label: "Details", run: () => {} }],
            },
          ],
        },
        {},
        { workbench },
      ).nodes[0]!;
    expect(row().contextMenuItems?.map((item) => item.label)).toEqual(["Details", "Open in side panel"]);
    const retained = row();
    registration.dispose();
    expect(retained.contextMenuItems?.map((item) => item.label)).toEqual(["Details"]);
  } finally {
    await workbench.dispose();
  }
});

test("external destinations keep the resource status and add an outbound arrow only to web links", () => {
  const workbench = createWorkbench();
  const resource = { type: "ci-run", id: "42", icon: "circle-check", iconColor: "fg.success", iconLabel: "Succeeded" };
  const section = toTreeListSection(
    {
      id: "links",
      nodes: [
        { id: "web", label: "Run", resource, target: { kind: "href", href: "https://example.org/run/42" } },
        { id: "local", label: "Local", resource },
        { id: "internal", label: "Internal", target: { kind: "href", href: "/projects/p/home" } },
        { id: "ref", label: "Ref", target: { kind: "href", href: "pst://extension-resource/note/1" } },
      ],
    },
    {},
    { workbench },
  );
  expect(section.nodes[0]?.icon).toMatchObject({
    props: {
      content: "Succeeded",
      children: {
        props: { children: { props: { name: "circle-check", color: "fg.success", "aria-label": "Succeeded" } } },
      },
    },
  });
  expect(section.nodes[0]?.endContent).toMatchObject({ props: { children: { props: { name: "arrow-up-right" } } } });
  expect(section.nodes[1]?.endContent).toBeUndefined();
  for (const node of section.nodes.slice(2)) expect(node.endContent).toMatchObject({ props: { children: undefined } });
});

// Critical: one session's change reads the whole session list again. Rebuilding every row re-renders every row's
// tooltip and menu in the Sidenav while agents stream.
test("an unchanged row keeps its adapted row when its tree reads again, and calls the latest callbacks", () => {
  const workbench = createWorkbench();
  const kept: TreeNode = {
    id: "kept",
    label: "Kept",
    actions: [{ id: "rename", label: "Rename", params: { name: { type: "text" as const } }, run: () => {} }],
  };
  const group: TreeNode = { id: "today", label: "Today", collapsible: true, children: [kept] };
  const requests: string[] = [];
  const adapt = (nodes: TreeNode[], label: string) =>
    toTreeListSection({ id: "sessions", nodes }, {}, { workbench, onRequestParams: () => requests.push(label) })
      .nodes[0]!;

  const first = adapt([group], "first");
  const second = adapt([group], "second");
  expect(second).toBe(first);
  second.children?.[0]?.contextMenuItems?.find((item) => item.label === "Rename")?.onAction?.();
  expect(requests).toEqual(["second"]);

  const changed = adapt([{ ...group, children: [kept, { id: "new", label: "New" }] }], "third");
  expect(changed).not.toBe(first);
  expect(changed.children?.[0]).toBe(first.children?.[0]);

  workbench.context.set("test.flag", true);
  expect(adapt([group], "fourth").children?.[0]).not.toBe(first.children?.[0]);
});
