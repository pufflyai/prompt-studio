import i18n from "@/i18n";
import { workbenchText } from "@/i18n/workbench-text";
import { cloudSettingsSectionId } from "@/shared/app/cloud-settings-section";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { dashboardEditableTemplatesContextKey } from "@/shared/extensions/workbench-extension-contributions";
import {
  standardResourceIcons,
  type WorkbenchModuleContext,
  type WorkbenchPanelRenderInput,
} from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { AppearanceSettingsPanel } from "./components/appearance-settings-panel";
import { AutomationSettingsPanel } from "./components/automation-settings-panel";
import { CloudSettingsPanel } from "./components/cloud-settings-panel";
import { EnvironmentAccessPanel } from "./components/environment-access-panel";
import { KeyboardShortcutsSettingsPanel } from "./components/keyboard-shortcuts-settings-panel";
import { MachineTokensPanel } from "./components/machine-tokens-panel";
import { ProjectDangerZone } from "./components/project-danger-zone";
import { ProjectFolderPanel } from "./components/project-folder-panel";
import { RuntimeSettingsPanel } from "./components/runtime-settings-panel";
import { TemplateSettingsEditor } from "./components/template-settings-editor";
import {
  getProjectTemplateAssets,
  type ProjectTemplateAsset,
  templateTypesForProject,
} from "./data/template-provider-api";

// The default settings entry opened by the command/sidenav. It is global, so it
// stays reachable even when no project is selected.
export const dashboardSettingsDefaultPanel = {
  id: "runtime",
  get title() {
    return workbenchText("runtime");
  },
  icon: standardResourceIcons.settings,
};

const settingsViewIds = {
  runtime: "dashboard.settings.runtime",
  appearance: "dashboard.settings.appearance",
  keyboardShortcuts: "dashboard.settings.keyboard-shortcuts",
  projectFolder: "dashboard.settings.project-folder",
  template: "dashboard.settings.template",
  machineTokens: "dashboard.settings.machine-tokens",
  dangerZone: "dashboard.settings.danger-zone",
} as const;

const settingsItem = <TItem,>(input: WorkbenchPanelRenderInput, panelId: string) => {
  const itemId = input.instance.resource?.metadata?.itemId;
  return typeof itemId === "string"
    ? (input.workbench.settings.getCollectionItem(panelId, itemId) as TItem | undefined)
    : undefined;
};

export const machineTokensSettingsPanel = {
  kind: "view" as const,
  id: "machine-tokens",
  get title() {
    return i18n.t("machineTokens", { ns: "settings" });
  },
  section: "project",
  scope: "project" as const,
  order: 50,
  icon: "KeyRound",
  viewId: settingsViewIds.machineTokens,
};

const registerProjectTools = (ctx: WorkbenchModuleContext) => {
  const tools = [
    { id: "automations", titleKey: "automations.title", icon: "Timer", order: 30, Panel: AutomationSettingsPanel },
    {
      id: "environment-access",
      titleKey: "environmentAccess.title",
      icon: "KeyRound",
      order: 35,
      Panel: EnvironmentAccessPanel,
    },
  ] as const;
  for (const { id, titleKey, icon, order, Panel } of tools) {
    const title = () => i18n.t(`projectSettings.extensionsPanel.${titleKey}`, { ns: "projects" });
    const viewId = `dashboard.settings.${id}`;
    ctx.views.registerView({
      id: viewId,
      get title() {
        return title();
      },
      body: {
        kind: "react",
        render: () => {
          const projectId = getDashboardSelectedProjectId(ctx);
          return projectId ? <Panel key={projectId} projectId={projectId} /> : null;
        },
      },
    });
    ctx.settings.registerPanel({
      id,
      get title() {
        return title();
      },
      kind: "view",
      section: "project",
      scope: "project",
      order,
      icon,
      viewId,
    });
  }
};

// Registers the dashboard's settings sections and panels against the workbench
// settings registry. The unified surface (`createWorkbenchSettingsModule`) turns
// these into the navigation tree and dispatching panel.
export const registerDashboardSettingsContributions = (ctx: WorkbenchModuleContext) => {
  ctx.settings.registerSection({
    id: "workbench",
    get title() {
      return workbenchText("workbench");
    },
    order: 10,
    scope: "global",
  });
  ctx.settings.registerSection({
    id: "project",
    get title() {
      return workbenchText("project");
    },
    order: 20,
    scope: "project",
  });

  ctx.settings.registerSection({ id: cloudSettingsSectionId, title: "Cloud", order: 30, scope: "global" });
  ctx.views.registerView({
    id: "dashboard.settings.cloud",
    title: "Cloud settings",
    body: {
      kind: "react",
      render: ({ workbench }) => <CloudSettingsPanel projectId={getDashboardSelectedProjectId(workbench)} />,
    },
  });
  ctx.settings.registerPanel({
    id: "cloud",
    title: "Cloud settings",
    section: cloudSettingsSectionId,
    kind: "view",
    scope: "global",
    order: 30,
    icon: "Cloud",
    viewId: "dashboard.settings.cloud",
  });

  ctx.views.registerView({
    id: settingsViewIds.runtime,
    get title() {
      return workbenchText("runtime");
    },
    body: { kind: "react", render: () => <RuntimeSettingsPanel projectId={getDashboardSelectedProjectId(ctx)} /> },
  });
  ctx.views.registerView({
    id: settingsViewIds.appearance,
    get title() {
      return i18n.t("appearance.title", { ns: "settings" });
    },
    body: { kind: "react", render: ({ workbench }) => <AppearanceSettingsPanel workbench={workbench} /> },
  });
  ctx.views.registerView({
    id: settingsViewIds.keyboardShortcuts,
    get title() {
      return workbenchText("keyboardShortcuts");
    },
    body: { kind: "react", render: ({ workbench }) => <KeyboardShortcutsSettingsPanel workbench={workbench} /> },
  });
  ctx.views.registerView({
    id: settingsViewIds.projectFolder,
    get title() {
      return workbenchText("projectFolder");
    },
    body: {
      kind: "react",
      render: ({ workbench }) => {
        const projectId = getDashboardSelectedProjectId(ctx);
        return <ProjectFolderPanel key={projectId} projectId={projectId} workbench={workbench} />;
      },
    },
  });
  registerProjectTools(ctx);
  ctx.views.registerView({
    id: settingsViewIds.template,
    get title() {
      return workbenchText("template");
    },
    body: {
      kind: "react",
      layout: "full-width",
      render: (input) => {
        const template = settingsItem<ProjectTemplateAsset>(input, "templates");
        return template ? (
          <TemplateSettingsEditor
            key={template.id}
            template={template}
            onDeleted={() => {
              ctx.settings.refresh();
              void ctx.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, {
                panelId: dashboardSettingsDefaultPanel.id,
              });
            }}
          />
        ) : null;
      },
    },
  });
  ctx.views.registerView({
    id: settingsViewIds.machineTokens,
    get title() {
      return i18n.t("machineTokens", { ns: "settings" });
    },
    body: { kind: "react", render: () => <MachineTokensPanel projectId={getDashboardSelectedProjectId(ctx)} /> },
  });
  ctx.views.registerView({
    id: settingsViewIds.dangerZone,
    get title() {
      return i18n.t("projectSettings.extensionsPanel.detail.dangerZone", { ns: "projects" });
    },
    body: {
      kind: "react",
      render: (input) => {
        const projectId = getDashboardSelectedProjectId(ctx);
        return (
          <ProjectDangerZone
            key={projectId}
            projectId={projectId}
            onDeleted={() => {
              if (projectId === getDashboardSelectedProjectId(ctx))
                void input.workbench.commands.executeCommand(dashboardCommandIds.clearSelectedProject);
            }}
          />
        );
      },
    },
  });

  ctx.settings.registerPanel({
    kind: "view",
    id: "runtime",
    get title() {
      return workbenchText("runtime");
    },
    section: "workbench",
    scope: "global",
    order: 10,
    icon: "Cpu",
    viewId: settingsViewIds.runtime,
  });
  ctx.settings.registerPanel({
    kind: "view",
    id: "appearance",
    get title() {
      return i18n.t("appearance.title", { ns: "settings" });
    },
    section: "workbench",
    scope: "global",
    order: 20,
    icon: "Palette",
    viewId: settingsViewIds.appearance,
  });

  ctx.settings.registerPanel({
    kind: "view",
    id: "keyboard-shortcuts",
    get title() {
      return workbenchText("keyboardShortcuts");
    },
    section: "workbench",
    scope: "global",
    order: 25,
    icon: "Keyboard",
    viewId: settingsViewIds.keyboardShortcuts,
  });

  ctx.settings.registerPanel({
    kind: "view",
    id: "project-folder",
    get title() {
      return workbenchText("projectFolder");
    },
    section: "project",
    scope: "project",
    order: 20,
    icon: "GitBranch",
    viewId: settingsViewIds.projectFolder,
  });

  ctx.settings.registerPanel<ProjectTemplateAsset>({
    kind: "collection",
    viewId: settingsViewIds.template,
    id: "templates",
    get title() {
      return workbenchText("templates");
    },
    section: "project",
    scope: "project",
    when: dashboardEditableTemplatesContextKey,
    order: 40,
    icon: "FileText",
    items: () => {
      const projectId = getDashboardSelectedProjectId(ctx);
      return projectId ? getProjectTemplateAssets(projectId) : [];
    },
    itemId: (template) => template.id,
    itemLabel: (template) => template.title || template.name,
    groupBy: {
      key: (template) => template.templateType,
      order: templateTypesForProject(getDashboardSelectedProjectId(ctx) ?? "").map((type) => type.id),
      label: (key) =>
        templateTypesForProject(getDashboardSelectedProjectId(ctx) ?? "").find((type) => type.id === key)?.label ?? key,
    },
  });

  ctx.settings.registerPanel({
    kind: "view",
    id: "danger-zone",
    get title() {
      return i18n.t("projectSettings.extensionsPanel.detail.dangerZone", { ns: "projects" });
    },
    section: "project",
    scope: "project",
    // Destructive actions stay last, below the panels extensions add to this group.
    order: Number.MAX_SAFE_INTEGER,
    icon: "TriangleAlert",
    viewId: settingsViewIds.dangerZone,
  });
};
