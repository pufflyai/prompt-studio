import { resourceKey } from "@pstdio/sdk/extensions";
import { getWorkbenchLocalization, workbenchText } from "@/workbench/model/shared/localization";
import {
  type PreferenceScope,
  standardResourceIcons,
  type WorkbenchModuleContext,
  type WorkbenchModuleContribution,
} from "../../model";
import { settingsLeaveGuard } from "./settings-leave-guard";
import { SettingsOverlay } from "./settings-overlay";
import type { SettingsHostFields } from "./settings-page-context";
import {
  isSettingsScopeVisible,
  settingsItemResource,
  settingsPanelResource,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "./settings-resources";
import { SettingsSurfacePanel } from "./settings-surface-panel";
import { buildSettingsTreeBody, FALLBACK_SECTION_ID } from "./settings-tree";

export interface WorkbenchSettingsModuleOptions extends SettingsHostFields {
  /** Maps a preference scope (e.g. "project") to its scope id; project entries hide until this resolves. */
  resolveScopeId?: (scope: PreferenceScope) => string | undefined;
  /** Heading shown at the top of the settings overlay. */
  title?: string;
}

// The single overlay placement that hosts the whole settings surface.
export const WORKBENCH_SETTINGS_WIDGET_ID = "workbench.settings";
export const WORKBENCH_SETTINGS_NAV_WIDGET_ID = "workbench.settings.nav";
export const WORKBENCH_SETTINGS_PANEL_WIDGET_ID = "workbench.settings.panel";

// Built-in command to open settings at the first visible panel. Always registered
// by the surface, so it is available in the command palette without host wiring;
// hosts only add a curated menu item pointing at this id if they want one.
export { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "./settings-resources";

const WIDGET_ID = WORKBENCH_SETTINGS_WIDGET_ID;

const resolveSettingsResource = async (
  ctx: WorkbenchModuleContext,
  panel: NonNullable<ReturnType<WorkbenchModuleContext["settings"]["getPanel"]>>,
  itemId: unknown,
) => {
  if (panel.kind !== "collection" || typeof itemId !== "string") return settingsPanelResource(panel);
  const item = await ctx.settings.resolveCollectionItem(panel.id, itemId);
  return settingsItemResource(panel.id, {
    id: itemId,
    label: item === undefined ? panel.title : panel.itemLabel(item),
  });
};

const openSettings = async (input: {
  args: unknown;
  ctx: WorkbenchModuleContext;
  hasProjectScope: () => boolean;
  isCurrent: () => boolean;
}) => {
  const { args, ctx, hasProjectScope, isCurrent } = input;
  const requested = args && typeof args === "object" ? args : undefined;
  const panelId = requested && "panelId" in requested ? requested.panelId : undefined;
  const itemId = requested && "itemId" in requested ? requested.itemId : undefined;
  const requestedPanel = typeof panelId === "string" ? ctx.settings.getPanel(panelId) : undefined;
  const isVisible = (entry: NonNullable<typeof requestedPanel>) =>
    !entry.parentPanelId && isSettingsScopeVisible(entry.scope, hasProjectScope()) && ctx.context.matches(entry.when);
  const panel =
    (requestedPanel && isVisible(requestedPanel) ? requestedPanel : undefined) ??
    ctx.settings.listPanels().find(isVisible);
  if (!panel) return undefined;
  const initialOverlay = ctx.layout.getLayout().regions.overlay.widgets.find((widget) => widget.viewId === WIDGET_ID);
  const resource =
    panel.kind === "collection" ? await resolveSettingsResource(ctx, panel, itemId) : settingsPanelResource(panel);
  if (!isCurrent()) return undefined;
  const current = ctx.layout.getLayout().regions.overlay.widgets.find((widget) => widget.viewId === WIDGET_ID);
  if (current?.widgetId !== initialOverlay?.widgetId) return undefined;
  if (current && resourceKey(current.resource) === resourceKey(resource)) return resource;
  if (!(await settingsLeaveGuard(ctx).request()) || !isCurrent()) return undefined;
  ctx.overlays.openOverlay(WIDGET_ID, {
    resource,
    title: resource.label,
  });
  return resource;
};

// The unified Settings surface: a full-window modal overlay containing a nav tree
// (derived from `ctx.settings`) and a dispatching panel, plus a resource presenter
// that pops the overlay. Contributors only call ctx.settings.registerSection/
// registerPanel — this renders and wires everything; hosts add no mode or presenter.
export const createWorkbenchSettingsModule = (
  options: WorkbenchSettingsModuleOptions = {},
): WorkbenchModuleContribution => {
  const title = options.title ?? workbenchText("settings");
  const hasProjectScope = () => options.resolveScopeId?.("project") !== undefined;

  return {
    id: "workbench.settings.surface",
    activate(ctx) {
      let navigationRevision = 0;
      ctx.views.registerView({
        id: WORKBENCH_SETTINGS_NAV_WIDGET_ID,
        title: workbenchText("settingsNavigation"),
        body: {
          kind: "tree",
          // Settings sections read as a single scannable list, so every section starts expanded.
          defaultExpandedSectionIds: [...ctx.settings.listSections().map((section) => section.id), FALLBACK_SECTION_ID],
          getBody: ({ signal, onProgress }) =>
            buildSettingsTreeBody({
              settings: ctx.settings,
              renderExtensionIcon: options.renderExtensionIcon,
              hasProjectScope: hasProjectScope(),
              matchesWhen: (when) => ctx.context.matches(when),
              signal,
              onProgress,
            }),
          getChildren: () => [],
        },
      });

      ctx.views.registerView({
        id: WORKBENCH_SETTINGS_PANEL_WIDGET_ID,
        title,
        body: {
          kind: "react",
          render: (input) => (
            <SettingsSurfacePanel
              credentialFields={options.credentialFields}
              renderExtensionIcon={options.renderExtensionIcon}
              input={input}
              settings={ctx.settings}
              resolveScopeId={options.resolveScopeId}
            />
          ),
        },
      });

      ctx.views.registerView({
        id: WIDGET_ID,
        title,
        body: {
          kind: "react",
          render: (input) => (
            <SettingsOverlay
              credentialFields={options.credentialFields}
              renderExtensionIcon={options.renderExtensionIcon}
              input={input}
              settings={ctx.settings}
              navTreeId={WORKBENCH_SETTINGS_NAV_WIDGET_ID}
              title={options.title}
              resolveScopeId={options.resolveScopeId}
            />
          ),
        },
      });
      ctx.overlays.registerOverlay({
        id: WIDGET_ID,
        viewId: WIDGET_ID,
        config: {
          size: "xl",
          scrollBehavior: "inside",
          contentHeight: "min(760px, 88vh)",
          contentMaxWidth: "min(760px, 94vw)",
          contentWidth: "94vw",
          // Settings hosts nested overlays (confirmations, popovers) that portal
          // outside this dialog's content; outside-interact dismissal would treat
          // clicks in them as "close settings". Esc and the close button remain.
          closeOnInteractOutside: false,
        },
      });

      ctx.commands.registerCommand(
        {
          id: WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
          get label() {
            return workbenchText("openSettings");
          },
          get category() {
            return workbenchText("settings");
          },
          icon: standardResourceIcons.settings,
        },
        {
          execute: (args) => {
            if (settingsLeaveGuard(ctx).getSnapshot()) return undefined;
            const revision = ++navigationRevision;
            return openSettings({ args, ctx, hasProjectScope, isCurrent: () => revision === navigationRevision });
          },
        },
      );

      // Keep the tree in sync as contributions register or their context conditions change.
      const refreshNavigation = () => {
        if (ctx.views.getView(WORKBENCH_SETTINGS_NAV_WIDGET_ID)) {
          ctx.views.refreshView(WORKBENCH_SETTINGS_NAV_WIDGET_ID);
        }
      };
      const localization = getWorkbenchLocalization();
      localization.on("languageChanged", refreshNavigation);
      const unsubscribeSettings = ctx.settings.store.subscribe(refreshNavigation);
      const unsubscribeContext = ctx.context.store.subscribe(refreshNavigation);
      return {
        dispose() {
          unsubscribeSettings();
          localization.off("languageChanged", refreshNavigation);
          unsubscribeContext();
        },
      };
    },
  };
};
