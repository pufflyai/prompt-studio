import { SettingsContentSkeleton } from "@pstdio/ui";
import { type ReactNode, Suspense } from "react";
import { lazyPanel } from "@/shared/components/lazy-panel";

// Register every panel synchronously. Load its controls only when presented.
export const RuntimeSettingsPanel = lazyPanel(async () => ({
  default: (await import("./components/runtime-settings-panel")).RuntimeSettingsPanel,
}));
export const AppearanceSettingsPanel = lazyPanel(async () => ({
  default: (await import("./components/appearance-settings-panel")).AppearanceSettingsPanel,
}));
export const AutomationSettingsPanel = lazyPanel(async () => ({
  default: (await import("./components/automation-settings-panel")).AutomationSettingsPanel,
}));
export const CloudSettingsPanel = lazyPanel(async () => ({
  default: (await import("./components/cloud-settings-panel")).CloudSettingsPanel,
}));
export const KeyboardShortcutsSettingsPanel = lazyPanel(async () => ({
  default: (await import("./components/keyboard-shortcuts-settings-panel")).KeyboardShortcutsSettingsPanel,
}));
export const MachineTokensPanel = lazyPanel(async () => ({
  default: (await import("./components/machine-tokens-panel")).MachineTokensPanel,
}));
export const ProjectDangerZone = lazyPanel(async () => ({
  default: (await import("./components/project-danger-zone")).ProjectDangerZone,
}));
export const ProjectFolderPanel = lazyPanel(async () => ({
  default: (await import("./components/project-folder-panel")).ProjectFolderPanel,
}));
export const TemplateSettingsEditor = lazyPanel(async () => ({
  default: (await import("./components/template-settings-editor")).TemplateSettingsEditor,
}));

export const SettingsCredentials = lazyPanel(async () => ({
  default: (await import("./settings-credentials")).SettingsCredentials,
}));

export const settingsContent = (view: ReactNode) => <Suspense fallback={<SettingsContentSkeleton />}>{view}</Suspense>;
