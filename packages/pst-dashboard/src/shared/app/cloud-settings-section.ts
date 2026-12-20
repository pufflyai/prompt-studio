import { contributionRefId } from "@pstdio/sdk/extensions";

// Core owns this group even when the optional Cloud administration extension is disabled.
export const cloudSettingsSection = { extensionId: "pstdio", kind: "settings-section", id: "cloud" } as const;
export const cloudSettingsSectionId = contributionRefId(cloudSettingsSection);
