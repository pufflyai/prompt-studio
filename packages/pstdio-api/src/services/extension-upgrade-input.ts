import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
export type UpgradeDestination = {
  installedSourcePath: string;
  upgradeFromVersion: string | null;
  upgradeBase: NonNullable<InstallExtensionSourceInput["upgradeBase"]>;
  repoPath?: string;
};
