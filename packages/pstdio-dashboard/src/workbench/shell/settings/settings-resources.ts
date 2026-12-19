import type { ResourceRef, SettingsRegistry, SettingsScope } from "../../model";
export const SETTINGS_RESOURCE_KIND = "workbench-settings";
export const WORKBENCH_SETTINGS_OPEN_COMMAND_ID = "workbench.settings.open";
export const settingsPanelResource = (panel: { id: string; title: string; icon?: string }): ResourceRef => ({
  type: SETTINGS_RESOURCE_KIND,
  id: panel.id,
  label: panel.title,
  icon: panel.icon,
  metadata: { panelId: panel.id },
});
export const settingsItemResource = (
  panelId: string,
  item: {
    id: string;
    label: string;
    icon?: string;
  },
): ResourceRef => ({
  type: SETTINGS_RESOURCE_KIND,
  id: `${panelId}::${item.id}`,
  label: item.label,
  icon: item.icon,
  metadata: { panelId, itemId: item.id },
});
// Project-scoped entries stay hidden until a project scope id is available; global
// entries are always visible. Mirrors the old dashboards' projectless behavior.
export const isSettingsScopeVisible = (scope: SettingsScope | undefined, hasProjectScope: boolean) =>
  (scope ?? "project") !== "project" || hasProjectScope;

export const getSettingsResourceTitle = (settings: SettingsRegistry, resource?: ResourceRef) => {
  if (resource?.type !== SETTINGS_RESOURCE_KIND) return undefined;
  const { itemId, panelId } = resource.metadata ?? {};
  if (typeof itemId === "string") return resource.label;
  return typeof panelId === "string" ? settings.getPanel(panelId)?.title : undefined;
};
