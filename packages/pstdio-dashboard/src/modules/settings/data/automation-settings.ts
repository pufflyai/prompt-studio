import type { ProjectExtensionInstance, WorkbenchExtensionAutomationRecord } from "@pstdio/sdk/api";
import type { ExtensionStringResolver } from "@/shared/extensions/extension-localization";

type Owner = Pick<ProjectExtensionInstance, "id" | "displayName" | "icon" | "extensionId" | "enabled">;
type Schedule = Pick<
  WorkbenchExtensionAutomationRecord,
  "id" | "extensionId" | "extensionInstanceId" | "title" | "cron" | "enabled"
>;

export interface AutomationSettingsGroup {
  id: string;
  displayName: string;
  icon?: string;
  disabled: boolean;
  automations: { id: string; title: string; cron: string; enabled: boolean }[];
}

// Inventory and metadata can refresh independently when an extension is replaced.
export const projectAutomationGroups = (
  extensions: Owner[],
  schedules: Schedule[],
  resolve: ExtensionStringResolver,
  sourceChanging: (instanceId: string) => boolean,
) => {
  const owners = new Map(extensions.filter((item) => item.enabled).map((item) => [item.id, item]));
  const groups = new Map<string, AutomationSettingsGroup>();
  for (const schedule of schedules) {
    const owner = schedule.extensionInstanceId && owners.get(schedule.extensionInstanceId);
    if (!owner || owner.extensionId !== schedule.extensionId) continue;
    const { id, displayName, icon } = owner;
    let group = groups.get(id);
    if (!group) {
      group = { id, displayName, icon, disabled: sourceChanging(id), automations: [] };
      groups.set(id, group);
    }
    group.automations.push({
      id: schedule.id,
      title: resolve(schedule.title, owner.extensionId),
      cron: schedule.cron,
      enabled: schedule.enabled,
    });
  }
  return [...groups.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
};
