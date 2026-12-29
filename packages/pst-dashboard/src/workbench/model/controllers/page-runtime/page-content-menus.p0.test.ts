import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { openOwnedViewMenu } from "../panel-menus/open-view-menu";

const pageRef = (id: string) => ({ kind: "page" as const, extensionId: "test", id });

const setup = (companions = false) => {
  const w = createWorkbench();
  w.modes.registerMode({ id: "project", activate() {} });
  for (const id of ["editor", "properties", "tool", "resources", "activity"])
    w.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
  w.viewMenus.registerViewMenu({
    id: "properties-menu",
    ownerViewId: "editor",
    viewId: "properties",
    side: "right",
    priority: 200,
  });
  if (companions) {
    w.viewMenus.registerViewMenu({
      id: "resources-menu",
      ownerViewId: "editor",
      viewId: "resources",
      side: "right",
      priority: 100,
    });
    w.viewMenus.registerViewMenu({
      id: "activity-menu",
      ownerViewId: "editor",
      viewId: "activity",
      side: "right",
      priority: 0,
    });
  }
  if (companions)
    w.pages.registerPage({
      id: "home",
      ref: pageRef("home"),
      path: "home",
      modeId: "project",
    });
  w.pages.registerPage({
    id: "record",
    ref: pageRef("record"),
    path: "record",
    modeId: "project",
    ...(companions
      ? { parentId: "home", resource: { kinds: [{ kind: "resource-kind" as const, id: "record" }] } }
      : {}),
    view: { kind: "view", id: "editor" },
  });
  w.pageLocations.setProject("project-1");
  w.pageLocations.navigate({
    kind: "page",
    page: pageRef("record"),
    ...(companions ? { resource: { type: "record", id: "A" } } : {}),
  });
  return w;
};

const rightMenus = (w: ReturnType<typeof createWorkbench>) =>
  w.layout.getLayout().regions["main-right-menu"].widgets.map((placement) => placement.viewId);

test("Main view menus stay with their owner", () => {
  const w = setup();
  expect(rightMenus(w)).toEqual(["properties"]);
  // Unrelated layout changes reconcile menu ownership without orphaning page-content menus.
  w.layout.reconcilePanelMenus();
  expect(rightMenus(w)).toEqual(["properties"]);
});

test("menus start closed and remember the owner's selection", () => {
  const w = setup(true);
  const active = () => {
    const region = w.layout.getLayout().regions["main-right-menu"];
    return region.widgets.find((item) => item.widgetId === region.activeWidgetId)?.viewId;
  };
  const isOpen = () =>
    w.panelMenuState.isOpen(`panel-menu:${w.layout.getLayout().regions["main-right-menu"].activeWidgetId}`);
  expect(active()).toBe("properties");
  expect(isOpen()).toBe(false);
  const activity = w.layout.getLayout().regions["main-right-menu"].widgets.find((item) => item.viewId === "activity")!;
  openOwnedViewMenu(w, activity.menuOwnerWidgetId!, "activity-menu");
  expect(active()).toBe("activity");
  const navigate = (id: string) =>
    w.pageLocations.navigate({ kind: "page", page: pageRef("record"), resource: { type: "record", id } });
  navigate("A");
  expect(active()).toBe("activity");
  for (const id of ["B", "A"]) {
    navigate(id);
    expect(active()).toBe("activity");
    expect(isOpen()).toBe(true);
  }
  w.dispose();
});
