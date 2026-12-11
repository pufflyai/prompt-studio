import { cloudSettingsSection } from "@/shared/app/cloud-settings-section";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";

// Core owns sign-in, devices and sync. Keep the optional extension's team administration in that group.
export const replaceLegacyCloudContributions = (metadata: ResolvedWorkbenchExtensionMetadata) => ({
  ...metadata,
  statusBarItems: metadata.statusBarItems.filter(({ id }) => id !== "pstdio.cloud.status-bar-item.cloud"),
  settingsSections: metadata.settingsSections?.filter(({ id }) => id !== "pstdio.cloud.settings-section.cloud"),
  settingsPanels: metadata.settingsPanels
    .filter(({ id }) => id !== "pstdio.cloud.settings-panel.cloud")
    .map((panel) => (panel.extensionId === "pstdio.cloud" ? { ...panel, section: cloudSettingsSection } : panel)),
});
