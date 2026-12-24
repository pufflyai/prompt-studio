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

/**
 * While the flag is off the widget stays hidden and G S keeps opening the Sessions page. The flag acts only while the
 * Sessions provider declares the widget, so a provider without it keeps its navigation item and its own G S page.
 */
export const registerSessionsWidgetFlag = (ctx: WorkbenchModuleContext) => {
  let pageShortcut: Disposable | undefined;
  const sync = () => {
    const declared = Boolean(ctx.statusBar.getItem(widgetId));
    const enabled = declared && widgetEnabled();
    ctx.statusBar.setItemHidden(widgetId, !enabled);
    ctx.context.set(sessionsWidgetContextKey, enabled);
    // The provider binds G S to the widget. While the widget is hidden or not drawn, as in Main fullscreen,
    // the host keeps G S on the Sessions page.
    if (!declared || ctx.statusBar.canOpenItem(widgetId)) {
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
  const unsubscribeSettings = getInstallationSettings().subscribe(sync);
  let { items, renderedItemIds } = ctx.statusBar.store.getState();
  const unsubscribeItems = ctx.statusBar.store.subscribe((state) => {
    if (state.items === items && state.renderedItemIds === renderedItemIds) return;
    ({ items, renderedItemIds } = state);
    sync();
  });
  return {
    dispose() {
      unsubscribeSettings();
      unsubscribeItems();
      pageShortcut?.dispose();
    },
  };
};
