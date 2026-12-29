import { afterEach, beforeEach, expect, test } from "bun:test";
import { Button } from "@chakra-ui/react";
import { useEffect } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";
import {
  createWorkbench,
  getWorkbenchRenderers,
  type RegisteredWorkbenchView,
  rendererReadKey,
  type WorkbenchPanelInstance,
  type WorkbenchPanelRenderInput,
  type WorkbenchPanelTab,
  type WorkbenchTabSnapshot,
} from "../model";
import { workbenchSingleTabContextKey } from "../model/workbench-built-ins";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { TestEnvironment } from "./environment.fixture";
import { useRendererRead } from "./use-renderer-read";
import { ViewContent } from "./view-content";
import { installViewPanelPage } from "./view-panel-page.fixture";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
let restorePage: () => void;
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  restorePage = installViewPanelPage();
});
afterEach(async () => {
  await act(async () => renderer?.unmount());
  renderer = undefined;
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
  restorePage();
});

type Children = NonNullable<RegisteredWorkbenchView["content"]>["children"];
const id = "owner.view.page";
const workspace = { type: "workspace", id: "one", extensionId: "pstdio" };
const setup = (children?: Children, live?: WorkbenchPanelTab) => {
  const workbench = createWorkbench();
  const counts = { mounted: 0, unmounted: 0 };
  const Body = () => {
    useEffect(() => {
      counts.mounted++;
      return () => {
        counts.unmounted++;
      };
    }, []);
    return <main />;
  };
  workbench.views.registerView({
    id,
    title: "Page",
    content: children && { extensionId: "owner", children, live },
    body: { kind: "react", render: () => <Body /> },
  });
  return { workbench, counts };
};

const viewElement = (
  workbench: ReturnType<typeof createWorkbench>,
  instance: Partial<WorkbenchPanelInstance> = {},
  input: Partial<WorkbenchPanelRenderInput> = {},
) => (
  <WorkbenchThemeProvider>
    <TestEnvironment>
      <ViewContent
        binding={getWorkbenchRenderers(workbench).getRenderer(id)!}
        input={{
          workbench,
          panel: { id, title: "Page", region: "main", rendererId: id },
          instance: { instanceId: "tab", panelId: id, viewId: id, closable: true, ...instance },
          refresh() {},
          ...input,
        }}
      />
    </TestEnvironment>
  </WorkbenchThemeProvider>
);
const render = async (...props: Parameters<typeof viewElement>) => {
  const element = viewElement(...props);
  await act(async () => {
    if (renderer) renderer.update(element);
    else renderer = create(element);
  });
};
const buttons = () => renderer!.root.findAll((node) => node.type === "button");

test("a view body stays mounted when its placement gains a resource or its resource is being removed", async () => {
  const { workbench, counts } = setup();
  await render(workbench);
  await render(workbench, { resource: workspace });
  await render(workbench);
  await render(workbench, { resource: workspace });
  await act(async () => {
    await workbench.resources.preview.begin(workspace, { removed: true });
  });
  expect(counts).toEqual({ mounted: 1, unmounted: 0 });
});

test("a failed Live query keeps its last controls and reports the failure while the view is visible", async () => {
  let snapshot: WorkbenchTabSnapshot = { content: [{ id: "tools", rows: [{ id: "refresh", label: "Refresh" }] }] };
  const listeners = new Set<() => void>();
  const { workbench } = setup([{ kind: "live" }, { kind: "body" }], {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
  const errors = () => workbench.notifications.listNotifications().filter((notice) => notice.level === "error").length;
  await render(workbench, {}, { visible: false });
  await act(async () => {
    snapshot = { ...snapshot, loadState: "failed" };
    for (const listener of listeners) listener();
  });
  expect([buttons().length, errors()]).toEqual([1, 0]);
  await render(workbench, {}, { visible: true });
  expect([buttons().length, errors()]).toEqual([1, 1]);
});

test("a file view in a Panel opens with the tab that shows it", async () => {
  const { workbench } = setup([
    { kind: "body" },
    { kind: "panel", id: "notes", side: "right", defaultOpen: true, view: { kind: "view", id: "notes" } },
  ]);
  const editor = { kind: "view" as const, extensionId: "owner", id: "editor" };
  workbench.views.registerView({
    id: "owner.view.notes",
    title: "Notes",
    body: {
      kind: "file",
      saveMode: "manual",
      load: () => ({ textEditor: editor, textDocument: { sourceId: "note", params: {} } }),
    },
  });
  workbench.views.registerView({
    id: "owner.view.editor",
    title: "Editor",
    body: { kind: "react", render: () => <article /> },
  });
  workbench.shellPlacements.registerPlacement({
    id: "page",
    item: { kind: "view", view: { kind: "view", id }, presence: "closed" },
    region: "side",
  });
  workbench.shellPlacements.openPlacement({ placementId: "page", region: "side" });
  await render(workbench, workbench.layout.listPanelInstances("side")[0]);
  await act(async () => Bun.sleep(0));
  expect(renderer!.root.findAllByType("article")).toHaveLength(1);
});

test("an included file view opens with the tab that shows it", async () => {
  const { workbench } = setup([{ kind: "body" }, { kind: "include", view: { kind: "view", id: "notes" } }]);
  const editor = { kind: "view" as const, extensionId: "owner", id: "editor" };
  workbench.views.registerView({
    id: "owner.view.notes",
    title: "Notes",
    body: {
      kind: "file",
      saveMode: "manual",
      load: () => ({ textEditor: editor, textDocument: { sourceId: "note", params: {} } }),
    },
  });
  workbench.views.registerView({
    id: "owner.view.editor",
    title: "Editor",
    body: { kind: "react", render: () => <article /> },
  });
  workbench.shellPlacements.registerPlacement({
    id: "page",
    item: { kind: "view", view: { kind: "view", id }, presence: "closed" },
    region: "side",
  });
  workbench.shellPlacements.openPlacement({ placementId: "page", region: "side" });
  await render(workbench, workbench.layout.listPanelInstances("side")[0]);
  await act(async () => Bun.sleep(0));
  expect(renderer!.root.findAllByType("article")).toHaveLength(1);
});

test("every view in a composition loads its own data, including one view shown in two Panels", async () => {
  const panel = (panelId: string, side: "left" | "right", view: string) =>
    ({ kind: "panel", id: panelId, side, defaultOpen: true, view: { kind: "view", id: view } }) as const;
  const { workbench } = setup();
  const Loaded = ({ instance }: { instance: WorkbenchPanelInstance }) => {
    const viewId = instance.viewId!;
    const read = useRendererRead({
      workbench,
      ownerKey: rendererReadKey(instance),
      queryKey: viewId,
      sourceId: viewId,
      load: () => viewId,
    });
    return <output>{read.value}</output>;
  };
  const register = (viewId: string, children?: Children) =>
    workbench.views.registerView({
      id: viewId,
      title: viewId,
      content: children && { extensionId: "owner", children },
      body: { kind: "react", render: ({ instance }) => <Loaded instance={instance} /> },
    });
  register("owner.view.list");
  register("owner.view.links");
  register("owner.view.nested", [
    { kind: "body" },
    { kind: "include", view: { kind: "view", id: "links" } },
    panel("list", "right", "list"),
  ]);
  register("owner.view.studio", [panel("list", "left", "list"), { kind: "body" }, panel("nested", "right", "nested")]);
  workbench.shellPlacements.registerPlacement({
    id: "studio",
    item: { kind: "view", view: { kind: "view", id: "owner.view.studio" }, presence: "closed" },
    region: "side",
  });
  workbench.shellPlacements.openPlacement({ placementId: "studio", region: "side" });
  const [instance] = workbench.layout.listPanelInstances("side");
  await act(async () => {
    renderer = create(
      <WorkbenchThemeProvider>
        <TestEnvironment>
          <ViewContent
            binding={getWorkbenchRenderers(workbench).getRenderer("owner.view.studio")!}
            input={{
              workbench,
              panel: { id: "owner.view.studio", title: "Studio", region: "side", rendererId: "owner.view.studio" },
              instance: instance!,
              refresh() {},
            }}
          />
        </TestEnvironment>
      </WorkbenchThemeProvider>,
    );
  });
  await act(async () => Bun.sleep(20));
  const loaded = renderer!.root.findAllByType("output").map((node) => node.props.children);
  expect(loaded.sort()).toEqual([
    "owner.view.links",
    "owner.view.list",
    "owner.view.list",
    "owner.view.nested",
    "owner.view.studio",
  ]);
  // Open panels resize with the shared split handle, and closing one keeps the body mounted.
  const handles = () =>
    renderer!.root
      .findAll((node) => node.type === "div" && node.props.role === "separator" && node.props.tabIndex === 0)
      .map((node) => node.props["aria-label"]);
  expect(handles().sort()).toEqual(["Resize owner.view.list", "Resize owner.view.list", "Resize owner.view.nested"]);
  const findBody = () =>
    renderer!.root.find((node) => node.type === Loaded && node.props.instance.viewId === "owner.view.studio");
  const body = findBody();
  const toggle = buttons().find((node) => node.props["aria-expanded"] === true)!;
  await act(async () => toggle.props.onClick({}));
  expect(handles()).toHaveLength(2);
  expect(findBody()).toBe(body);
});

test("a Panel's toggle sits at the Panel's end of the row and is filled only while the Panel is open", async () => {
  const { workbench } = setup(
    [
      { kind: "panel", id: "properties", side: "right", view: { kind: "view", id: "properties" } },
      { kind: "live" },
      { kind: "panel", id: "layers", side: "left", view: { kind: "view", id: "layers" } },
      { kind: "body" },
    ],
    {
      getSnapshot: () => ({ content: [{ id: "tools", rows: [{ id: "undo", label: "Undo" }] }] }),
      subscribe: () => () => {},
    },
  );
  for (const [name, title] of [
    ["properties", "Properties"],
    ["layers", "Layers"],
  ])
    workbench.views.registerView({
      id: `owner.view.${name}`,
      title: title!,
      body: { kind: "react", render: () => null },
    });
  await render(workbench);
  const controls = () => renderer!.root.findAllByType(Button).map((node) => node.props);
  const label = (props: ReturnType<typeof controls>[number]) => props["aria-label"] ?? [props.children].flat().at(-1);
  const labels = () => controls().map(label);
  const variant = (name: string) => controls().find((props) => label(props) === name)!.variant;
  expect(labels()).toEqual(["Layers", "Undo", "Properties"]);
  expect([variant("Layers"), variant("Properties")]).toEqual(["ghost", "ghost"]);
  await act(async () => buttons().at(-1)!.props.onClick({}));
  expect([variant("Layers"), variant("Properties")]).toEqual(["ghost", "subtle"]);
});

test("floating buttons leave the header and lie over the body, each Panel's at its own side", async () => {
  const command = { kind: "command" as const, id: "new" };
  const { workbench, counts } = setup([
    { kind: "panel", id: "layers", side: "left", view: { kind: "view", id: "layers" }, toggle: "floating" },
    { kind: "action", subject: "view", command, layout: ["icon", "label"], placement: "floating" },
    { kind: "action", subject: "view", command: { ...command, id: "export" }, layout: ["icon", "label"] },
    { kind: "body" },
  ]);
  for (const name of ["new", "export"])
    workbench.commands.registerCommand({ id: `owner.command.${name}`, label: name }, { execute() {} });
  workbench.views.registerView({
    id: "owner.view.layers",
    title: "Layers",
    body: { kind: "react", render: () => null },
  });
  await render(workbench);
  const names = (node: ReactTestInstance) =>
    node.findAll((child) => child.type === "button").map((button) => button.props["aria-label"]);
  const groups = () =>
    renderer!.root.findAll((node) => node.type === "div" && "data-view-floating-controls" in node.props);
  expect(names(renderer!.root.find((node) => node.type === "header"))).toEqual(["export"]);
  expect(groups().map(names)).toEqual([["Layers"], ["new"]]);
  await act(async () =>
    groups()[0]!
      .find((node) => node.type === "button")
      .props.onClick({}),
  );
  // The open Panel closes from its own title, so its button leaves the body.
  expect(groups().map(names)).toEqual([["new"]]);
  const panel = renderer!.root.find((node) => node.type === "div" && node.props["data-view-panel"] === "layers");
  await act(async () => panel.find((node) => node.type === "button").props.onClick({}));
  expect(groups().map(names)).toEqual([["Layers"], ["new"]]);
  expect(counts).toEqual({ mounted: 1, unmounted: 0 });
});

test("an action in the menu has no button, unless no menu shows it", async () => {
  const action = (id: string, placement?: "menu"): Children[number] => ({
    kind: "action",
    subject: "view",
    command: { kind: "command", id },
    layout: ["icon", "label"],
    placement,
  });
  const { workbench } = setup([action("add"), action("tidy", "menu"), { kind: "body" }]);
  for (const name of ["add", "tidy"])
    workbench.commands.registerCommand({ id: `owner.command.${name}`, label: name }, { execute() {} });
  await render(workbench);
  const names = () => buttons().map((button) => button.props["aria-label"]);
  expect(names()).toEqual(["add"]);
  await act(async () => workbench.fullscreen.enter());
  expect(names()).toEqual(["add", "tidy"]);
  await act(async () => workbench.fullscreen.exit());
  expect(names()).toEqual(["add"]);
  workbench.modes.registerMode({ id: "app", chrome: { nav: false }, activate() {} });
  await act(async () => workbench.modes.setActiveMode("app"));
  expect(names()).toEqual(["add", "tidy"]);
  await act(async () => workbench.modes.setActiveMode(undefined));
  expect(names()).toEqual(["add"]);
  await act(async () => workbench.context.set(workbenchSingleTabContextKey, true));
  expect(names()).toEqual(["add", "tidy"]);
});

test("a panel's button appears only while its tree has content, unless the panel opens by default", async () => {
  const panel = (name: string, defaultOpen?: boolean): Children[number] => ({
    kind: "panel",
    id: name,
    side: "right",
    defaultOpen,
    view: { kind: "view", id: name },
  });
  const { workbench, counts } = setup([panel("links"), panel("files", true), { kind: "body" }]);
  for (const name of ["links", "files"])
    workbench.views.registerView({
      id: `owner.view.${name}`,
      title: name,
      body: {
        kind: "tree",
        getChildren: () => [],
        getBody: ({ resource }) =>
          resource?.id === "linked" ? [{ id: "tickets", nodes: [{ id: "ticket", label: "Ticket" }] }] : [],
      },
    });
  const switches = () =>
    buttons()
      .map((button) => button.props["aria-label"])
      .filter((label) => label === "links" || label === "files");
  await render(workbench, { resource: workspace });
  expect(switches()).toEqual(["files"]);
  await render(workbench, { resource: { ...workspace, id: "linked" } });
  expect(switches()).toEqual(["links", "files"]);
  await render(workbench, { resource: workspace });
  expect(switches()).toEqual(["files"]);
  expect(counts).toEqual({ mounted: 1, unmounted: 0 });
});
