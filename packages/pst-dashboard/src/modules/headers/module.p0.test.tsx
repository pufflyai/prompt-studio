import { describe, expect, test } from "bun:test";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import {
  createWorkbench,
  matchesContextExpression,
  workbenchBreadcrumbLocationMenuPath,
} from "@/workbench/public/index";
import { registerCopyPageLink } from "./copy-page-link";
import { createHeadersModule } from "./module";

describe("createHeadersModule", () => {
  test("places page navigation in Nav Chrome without adding it to the Sidenav", async () => {
    const workbench = createWorkbench();

    workbench.registerModule(createHeadersModule());

    expect(workbench.layout.listPanelInstances("nav")).toContainEqual(
      expect.objectContaining({
        viewId: dashboardWidgetIds.projectHeader,
        closable: false,
      }),
    );
    expect(
      await workbench.navigationTrees.getSections({ kind: "mode", id: "project", extensionId: "pstdio" }, "header"),
    ).toEqual([]);
  });
});

test("Copy link starts in the selection gesture and confirms the copy in its own menu item", async () => {
  const workbench = createWorkbench();
  const url = "http://localhost/projects/project/files";
  const release = Promise.withResolvers<void>();
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const writes: string[] = [];
  Object.defineProperty(globalThis, "window", { configurable: true, value: { location: { href: url } } });
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: (value: string) => {
          writes.push(value);
          return release.promise;
        },
      },
    },
  });
  try {
    registerCopyPageLink(workbench);
    const action = workbench.commands.executeCommand("dashboard.page.copyLink");
    const visibleLabels = () =>
      workbench.layout
        .listMenuItems(workbenchBreadcrumbLocationMenuPath)
        .filter((item) => matchesContextExpression(workbench.context.snapshot(), item.when))
        .map((item) => item.label ?? workbench.commands.getCommand(item.commandId)?.command.label);
    expect(writes).toEqual([url]);
    expect(visibleLabels()).toEqual(["Copy link"]);
    release.resolve();
    await action;
    expect(visibleLabels()).toEqual(["Link copied"]);
    expect(workbench.notifications.listNotifications()).toEqual([]);
  } finally {
    release.resolve();
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor);
    else Reflect.deleteProperty(globalThis, "window");
    if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor);
    else Reflect.deleteProperty(globalThis, "navigator");
    await workbench.dispose();
  }
});
