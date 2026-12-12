import { cloudSettingsSection } from "@/shared/app/cloud-settings-section";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";

// Core owns sign-in, devices and sync. Older independently installed Cloud versions still keep
// project grants in Cloud management; only the grouped extension replaces that with Teams → Projects.
export const replaceLegacyCloudContributions = (metadata: ResolvedWorkbenchExtensionMetadata, coreCloud = true) => {
  if (!coreCloud) return metadata;
  const consolidated = metadata.settingsSections?.some(({ id }) => id === "pstdio.cloud.settings-section.cloud");
  return {
    ...metadata,
    statusBarItems: metadata.statusBarItems.filter(({ id }) => id !== "pstdio.cloud.status-bar-item.cloud"),
    settingsSections: metadata.settingsSections?.filter(({ id }) => id !== "pstdio.cloud.settings-section.cloud"),
    settingsPanels: metadata.settingsPanels
      .filter(({ id }) => !consolidated || id !== "pstdio.cloud.settings-panel.cloud")
      .map((panel) => (panel.extensionId === "pstdio.cloud" ? { ...panel, section: cloudSettingsSection } : panel)),
    views: metadata.views.map((view) =>
      !consolidated && view.id === "pstdio.cloud.view.settings" && view.title === "Cloud"
        ? { ...view, title: "Cloud management" }
        : view,
    ),
  };
};
