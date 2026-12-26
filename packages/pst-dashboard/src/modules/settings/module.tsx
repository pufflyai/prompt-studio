import { workbenchText } from "@/i18n/workbench-text";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { useEnabledProjectExtension } from "@/shared/extensions/use-project-extensions";
import {
  dashboardNavigationSections,
  registerDashboardNavigationContribution,
} from "@/shared/workbench/dashboard-navigation-contribution";
import { toDisposables } from "@/shared/workbench/disposable";
import {
  standardResourceIcons,
  type WorkbenchModuleContext,
  type WorkbenchModuleContribution,
  workbenchCommandPaletteMenuPath,
} from "@/workbench/public/index";
import { createWorkbenchSettingsModule, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { registerFeatureFlagCommands } from "./feature-flag-commands";
import { SettingsCredentials, settingsContent } from "./lazy-settings-panels";
import { dashboardSettingsDefaultPanel, registerDashboardSettingsContributions } from "./settings-contributions";

const SettingsExtensionIcon = (props: { projectId?: string; extensionId: string; size: "xs" | "sm" }) => {
  const { extension } = useEnabledProjectExtension(props.projectId, props.extensionId);
  return <ExtensionIcon name={extension?.icon} size={props.size} />;
};

const createSettingsFooterNode = (ctx: WorkbenchModuleContext) => ({
  id: "dashboard.settings",
  label: workbenchText("settings"),
  icon: standardResourceIcons.settings,
  canHide: true,
  target: {
    kind: "command" as const,
    commandId: WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
    args: {
      get panelId() {
        return getDashboardSelectedProjectId(ctx) ? dashboardSettingsDefaultPanel.id : "appearance";
      },
    },
  },
});

const registerSettingsSidenavs = (ctx: WorkbenchModuleContext) => {
  registerDashboardNavigationContribution(ctx, {
    id: "dashboard.settings.footer",
    modes: ["project"],
    slot: "footer",
    order: 1,
    getStructure: () => [{ ...dashboardNavigationSections.footer, nodes: [createSettingsFooterNode(ctx)] }],
    getSections: () => [{ ...dashboardNavigationSections.footer, nodes: [createSettingsFooterNode(ctx)] }],
  });
};

// The settings slice registers the dashboard's settings entries against the
// shared workbench settings surface. The surface owns the settings overlay,
// its navigation, and the presenter — the dashboard only adds project scope, the
// sidenav entry points, and a command to open it.
export const createSettingsModule = () =>
  ({
    id: "dashboard.settings",
    activate(ctx) {
      registerDashboardSettingsContributions(ctx);

      const surface = createWorkbenchSettingsModule({
        credentialFields: (props) => settingsContent(<SettingsCredentials {...props} />),
        renderExtensionIcon: (extensionId, size) => (
          <SettingsExtensionIcon projectId={getDashboardSelectedProjectId(ctx)} extensionId={extensionId} size={size} />
        ),
        resolveScopeId: (scope) => (scope === "project" ? getDashboardSelectedProjectId(ctx) : undefined),
      }).activate(ctx);

      registerSettingsSidenavs(ctx);
      ctx.keybindings.registerKeybinding({ action: createSettingsFooterNode(ctx).target, keybinding: "Mod+," });

      ctx.keybindings.registerKeybinding({
        action: { kind: "command", commandId: WORKBENCH_SETTINGS_OPEN_COMMAND_ID, args: { panelId: "appearance" } },
        keybinding: "I",
        label: workbenchText("appearanceSettings"),
        layer: "settings",
      });
      // The surface registers the "Open settings" command itself; just surface it
      // in the dashboard's command palette menu.
      ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
        commandId: WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
        args: createSettingsFooterNode(ctx).target.args,
        order: 40,
      });

      const unsubscribeProject = subscribeDashboardSelectedProject(ctx, () => ctx.settings.refresh());

      return [...toDisposables(surface), { dispose: unsubscribeProject }, registerFeatureFlagCommands(ctx)];
    },
  }) satisfies WorkbenchModuleContribution;
