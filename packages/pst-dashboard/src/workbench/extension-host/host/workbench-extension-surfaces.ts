import type { CommandExecuteRequest, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { text } from "pst-extensions/workbench";
import type { Disposable, PreferencePropertySchema, PreferenceScope, PreferenceValue } from "../../model";
import { workbenchText } from "../../model/shared/localization";
import {
  type CreateBridgeWebviewHostAdapters,
  getBridgeWebviewHostEventPublisher,
  renderBridgeWebviewFrame,
} from "../bridge/bridge-webview-renderer";
import { createWorkbenchExtensionWebviewAdapters } from "../bridge/webview-command-capabilities";
import { toBridgeWebviewConfig } from "../bridge/webview-contribution-config";
import type { InternalRegisterWorkbenchExtensionContributionsInput } from "./workbench-extension-host-types";

const settingsSectionIdDefault = "extensions";
const extensionSettingsOrderBase = 1_000;

const asPreferenceValue = (value: unknown): PreferenceValue | undefined =>
  value === undefined ? undefined : (value as PreferenceValue);

const preferenceScope = (scope: "global" | "project" | "device"): PreferenceScope =>
  scope === "project" ? "project" : "user";

const createExtensionHostAdapters = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  slotKind: NonNullable<CommandExecuteRequest["slot"]>["kind"],
  metadata: WorkbenchExtensionMetadata,
): CreateBridgeWebviewHostAdapters => {
  const createBase = createWorkbenchExtensionWebviewAdapters({
    artifacts: input.webviewArtifacts,
    executeCommand: input.executeCommand,
    extensionIdForWebview: (webviewId) => input.metadata.panels.find((panel) => panel.id === webviewId)?.extensionId,
    files: input.webviewFiles,
    metadata,
    projectId: input.projectId,
    slotKind,
  });
  return (context) => ({ ...createBase(context), ...input.createWebviewHostAdapters?.(context) });
};

export const registerWebviewPanels = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  metadata: WorkbenchExtensionMetadata,
) => {
  return input.metadata.panels.flatMap((panel) => {
    if (!panel.webview) return [];
    const webview = toBridgeWebviewConfig(panel.webview);
    const content = metadata.views.find((v) => v.id === panel.id)?.content;
    return [
      input.workbench.views.registerView({
        id: panel.id,
        ...(content && { content: { extensionId: panel.extensionId, children: content } }),
        header: panel.headerViewId ? { viewId: panel.headerViewId } : undefined,
        title: text(panel.title, panel.id),
        icon: panel.icon,
        body: {
          kind: "webview",
          layout: "fill",
          render: (renderInput) => {
            const embedded = input.metadata.settingsPanels.some(
              (settingsPanel) => settingsPanel.id === renderInput.instance.panelId && settingsPanel.parentPanelId,
            );
            let sizing = renderInput.sizing;
            const statusBar = renderInput.statusBar ?? renderInput.panel.region === "status";
            if (renderInput.panel.region === "status") sizing = "content-width";
            if (embedded) sizing = "content-height";
            const slotKind = input.metadata.settingsPanels.some(
              (settingsPanel) => settingsPanel.id === renderInput.instance.panelId && settingsPanel.viewId === panel.id,
            )
              ? "settings"
              : "panel";
            return (
              input.renderWebview?.(renderInput) ??
              renderBridgeWebviewFrame({
                visible: renderInput.visible,
                sizing,
                statusBar,
                context: {
                  workbench: renderInput.workbench,
                  webviewId: panel.id,
                  placement: renderInput.instance,
                  textTarget: renderInput.textTarget,
                  hostEvents: getBridgeWebviewHostEventPublisher(renderInput.workbench, renderInput.instance, {
                    projectId: input.projectId,
                    renderedViewId: panel.id,
                    statusBar,
                  }),
                },
                createHostAdapters: createExtensionHostAdapters(input, slotKind, metadata),
                createProps:
                  input.createWebviewProps ?? (({ placement }) => ({ placement, resource: placement.resource })),
                createTheme: input.createWebviewTheme,
                ownerId: panel.extensionId,
                title: text(panel.title, panel.id),
                webview,
              })
            );
          },
        },
      }),
    ];
  });
};

const viewMenuPlacementPriority = { first: 1_000_000, default: 0, last: -1_000_000 } as const;

export const registerViewMenus = (input: InternalRegisterWorkbenchExtensionContributionsInput) => [
  ...input.metadata.panels
    .flatMap((panel) => panel.panelMenus ?? [])
    .map((menu, index) =>
      input.workbench.viewMenus.registerViewMenu({
        id: menu.id,
        ownerViewId: menu.ownerPanelId,
        viewId: menu.viewId,
        side: menu.side,
        priority: viewMenuPlacementPriority[menu.placement ?? "default"] - index,
      }),
    ),
];

const registerPreferences = (input: InternalRegisterWorkbenchExtensionContributionsInput) => {
  const disposables: Disposable[] = [];
  // Keep the existing last-definition-wins rule for shared legacy names.
  const definitions = new Map(input.metadata.settingsDefinitions.map((setting) => [setting.key, setting]));
  const propertiesByOwner = new Map<string, Record<string, PreferencePropertySchema>>();
  for (const setting of definitions.values()) {
    const properties = propertiesByOwner.get(setting.extensionId) ?? Object.create(null);
    properties[setting.key] = {
      type: setting.type,
      scope: preferenceScope(setting.scope),
      default: asPreferenceValue(setting.default),
      enum: setting.enum as PreferenceValue[] | undefined,
      description: text(setting.description),
    } satisfies PreferencePropertySchema;
    propertiesByOwner.set(setting.extensionId, properties);
  }
  for (const [ownerId, properties] of propertiesByOwner) {
    disposables.push(input.workbench.preferences.registerSchema({ properties }, { ownerId }));
  }

  return disposables;
};

const registerSettingsSections = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  disposables: Disposable[],
) => {
  const sectionId = input.settingsSectionId ?? settingsSectionIdDefault;

  if (!input.workbench.settings.getSection(sectionId)) {
    disposables.push(
      input.workbench.settings.registerSection({
        id: sectionId,
        title: input.settingsSectionTitle ?? workbenchText("extensions"),
        order: 25,
      }),
    );
  }

  const sections = [...input.metadata.settingsSections].sort(
    (left, right) =>
      (left.order ?? 0) - (right.order ?? 0) ||
      left.extensionId.localeCompare(right.extensionId) ||
      left.id.localeCompare(right.id),
  );
  const submenus = new Map<string, { id: string; title: string; icon: string; order?: number }>();
  for (const section of sections) {
    if (section.submenuIcon) {
      submenus.set(section.id, {
        id: section.id,
        title: text(section.title, section.id),
        icon: section.submenuIcon,
        order: section.order,
      });
      continue;
    }
    disposables.push(
      input.workbench.settings.registerSection({
        id: section.id,
        title: text(section.title, section.id),
        order: section.order,
        scope: section.scope,
      }),
    );
  }

  return { sectionId, submenus, extensionSections: new Set(sections.map((section) => section.id)) };
};

export const registerSettings = (input: InternalRegisterWorkbenchExtensionContributionsInput) => {
  const disposables: Disposable[] = [];
  const { sectionId, submenus, extensionSections } = registerSettingsSections(input, disposables);
  disposables.push(...registerPreferences(input));
  const registerPanel = input.registerSettingsPanel ?? input.workbench.settings.registerPanel;
  const { settingsPanels, extensions } = input.metadata;
  const owners = new Map(
    extensions.map((extension) => [
      extension.id,
      { id: extension.id, title: text(extension.displayName, extension.name) },
    ]),
  );
  for (const [index, panel] of settingsPanels.entries()) {
    const section = panel.section && !extensionSections.has(panel.section) ? panel.section : sectionId;
    const submenu = submenus.get(panel.section ?? "");
    const ownerSection = panel.scope === "project" ? "project" : "workbench";
    disposables.push(
      registerPanel({
        id: panel.id,
        title: text(panel.title, panel.id),
        icon: panel.icon ?? "settings",
        kind: "view",
        order: submenu?.order ?? extensionSettingsOrderBase + index,
        section: submenu ? ownerSection : section,
        extension: owners.get(panel.extensionId),
        submenu,
        scope: panel.scope,
        parentPanelId: panel.parentPanelId,
        viewId: panel.viewId,
      }),
    );
  }

  for (const extension of owners.values()) registerNativeSettings(input, sectionId, extension, disposables);
  return disposables;
};

const registerNativeSettings = (
  input: InternalRegisterWorkbenchExtensionContributionsInput,
  sectionId: string,
  extension: { id: string; title: string },
  disposables: Disposable[],
) => {
  const { settingsPanels, settingsDefinitions } = input.metadata;
  const registerPanel = input.registerSettingsPanel ?? input.workbench.settings.registerPanel;
  const registerNativePanel = (
    page: { id: string; title: string; render: () => unknown },
    icon: string,
    order: number,
  ) => {
    const { id, title, render } = page;
    disposables.push(
      input.workbench.views.registerView({ id, title, body: { kind: "react", render } }),
      registerPanel({
        id,
        title,
        extension,
        viewId: id,
        section: sectionId,
        icon,
        kind: "view",
        scope: "project",
        order,
      }),
    );
  };
  const order = extensionSettingsOrderBase + settingsPanels.length;
  const render = input.renderDeclaredSettings;
  const editors = settingsPanels.filter((panel) => panel.extensionId === extension.id);
  const claimed = new Set(editors.flatMap((panel) => panel.settingKeys ?? []));
  const keys = settingsDefinitions
    .filter(
      (setting) =>
        setting.extensionId === extension.id &&
        !claimed.has(setting.key) &&
        ["string", "boolean", "number"].includes(setting.type),
    )
    .map((setting) => setting.key);
  const harness = input.harnessSettings?.(extension.id);
  const connections = input.connectionSettings?.(extension.id);
  if (render && keys.length) {
    registerNativePanel(
      {
        id: `${extension.id}.declared-settings`,
        title: editors.length || connections || harness ? workbenchText("general") : extension.title,
        render: () => render(extension.id, keys),
      },
      "settings",
      order,
    );
  }
  if (connections) registerNativePanel(connections, "plug", order + 1);
  if (harness) registerNativePanel(harness, "import", order + 2);
};
