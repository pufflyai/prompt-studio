import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import { getInstallationSettings, readConfirmedSettings } from "@/shared/settings/synced-settings";
import type { Disposable, WorkbenchModuleContext } from "@/workbench/public/index";

// Experiment: the Sessions provider declares a status-bar widget and binds G S to it.
const widgetId = contributionRefId({
  extensionId: sessionBrowser.pages.sessions.extensionId,
  kind: "status-bar-item",
  id: "sessions",
});

const widgetEnabled = () =>
  (getInstallationSettings().pending().sessions_widget_enabled ?? readConfirmedSettings()?.sessions_widget_enabled) ===
  true;

/** While the flag is off the widget stays hidden and G S keeps opening the Sessions page. */
export const registerSessionsWidgetFlag = (ctx: WorkbenchModuleContext) => {
  let pageShortcut: Disposable | undefined;
  const sync = () => {
    const enabled = widgetEnabled();
    ctx.statusBar.setItemHidden(widgetId, !enabled);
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
