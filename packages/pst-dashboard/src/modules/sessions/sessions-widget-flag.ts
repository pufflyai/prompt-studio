import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import { getInstallationSettings, readConfirmedSettings } from "@/shared/settings/synced-settings";
import type { Disposable, WorkbenchModuleContext } from "@/workbench/public/index";

// Experiment: the Sessions provider declares a status-bar widget and binds G S to it.
const widgetRef = () => ({ extensionId: sessionBrowser.pages.sessions.extensionId, id: "sessions" });
const widgetId = contributionRefId({ ...widgetRef(), kind: "status-bar-item" });

const sessionsWidgetContextKey = "sessionsWidgetEnabled";
const navigationItemId = contributionRefId({ ...widgetRef(), kind: "navigation-item" });

/** The widget replaces the Sessions navigation item while the flag is on. */
export const sessionsNavigationWhen = (item: { id: string }) =>
  item.id === navigationItemId ? `!${sessionsWidgetContextKey}` : undefined;

const widgetEnabled = () =>
  (getInstallationSettings().pending().sessions_widget_enabled ?? readConfirmedSettings()?.sessions_widget_enabled) ===
  true;

/** While the flag is off the widget stays hidden and G S keeps opening the Sessions page. */
export const registerSessionsWidgetFlag = (ctx: WorkbenchModuleContext) => {
  let pageShortcut: Disposable | undefined;
  const sync = () => {
    const enabled = widgetEnabled();
    ctx.statusBar.setItemHidden(widgetId, !enabled);
    ctx.context.set(sessionsWidgetContextKey, enabled);
    if (enabled) {
      pageShortcut?.dispose();
      pageShortcut = undefined;
      return;
    }
    pageShortcut ??= ctx.keybindings.registerKeybinding({
      action: { kind: "page", page: sessionBrowser.pages.sessions },
      keybinding: "S",
      layer: "go",
      sticky: true,
    });
  };
  sync();
  const unsubscribe = getInstallationSettings().subscribe(sync);
  return {
    dispose() {
      unsubscribe();
      pageShortcut?.dispose();
    },
  };
};
