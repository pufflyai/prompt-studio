import { expect, test } from "bun:test";
import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import { createWorkbench } from "@/workbench/public/index";
import { registerSessionsWidgetFlag } from "./sessions-widget-flag";

const extensionId = sessionBrowser.pages.sessions.extensionId;
const widgetId = contributionRefId({ kind: "status-bar-item", extensionId, id: "sessions" });
const pageShortcuts = (core: ReturnType<typeof createWorkbench>) =>
  core.keybindings.listKeybindings().filter((binding) => binding.layer === "go" && binding.action.kind === "page");

test("the Sessions widget flag acts only while the provider declares the widget", () => {
  const core = createWorkbench();
  core.views.registerView({ id: "list", title: "Sessions", body: { kind: "react", render: () => null } });
  const flag = registerSessionsWidgetFlag(core);
  // A provider without the widget keeps its navigation item and its own G S binding.
  expect(core.context.get("sessionsWidgetEnabled")).toBe(false);
  expect(pageShortcuts(core)).toHaveLength(0);
  // With the widget declared and the flag off, the widget hides and the host keeps G S on the Sessions page.
  const widget = core.statusBar.registerItem({ id: widgetId, viewId: "list", popoverViewId: "list", slot: "leading" });
  expect(core.statusBar.store.getState().hiddenItemIds?.[widgetId]).toBe(true);
  expect(pageShortcuts(core)).toHaveLength(1);
  // The widget's shortcut takes over only while it can open; an undrawn widget leaves G S on the page.
  const drawn = core.statusBar.markItemRendered(widgetId);
  expect(pageShortcuts(core)).toHaveLength(1);
  drawn.dispose();
  widget.dispose();
  expect(pageShortcuts(core)).toHaveLength(0);
  flag.dispose();
});
