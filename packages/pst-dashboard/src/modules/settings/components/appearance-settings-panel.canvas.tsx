import { frame, variants } from "../../../workbench/public/canvas";
import * as KeyboardShortcutsWidgetExamples from "../../keyboard-shortcuts/components/keyboard-shortcuts-widget.examples";
import * as AppearanceSettingsPanelExamples from "./appearance-settings-panel.examples";
import * as AutomationSettingsPanelExamples from "./automation-settings-panel.examples";
import * as KeyboardShortcutsSettingsPanelExamples from "./keyboard-shortcuts-settings-panel.examples";
import * as ProjectDefaultsCardExamples from "./project-defaults-card.examples";

export default { title: "Product/Settings/Preferences" };

export const Default = {
  name: "Appearance",
  ...frame(AppearanceSettingsPanelExamples.default, AppearanceSettingsPanelExamples.Default),
};

export const ByExtension = {
  name: "Automations",
  ...variants(AutomationSettingsPanelExamples.default, {
    "By extension": AutomationSettingsPanelExamples.ByExtension,
    "Updating extension": AutomationSettingsPanelExamples.UpdatingExtension,
    Empty: AutomationSettingsPanelExamples.Empty,
  }),
};

export const EditShortcut = {
  name: "Edit a shortcut",
  fullscreen: true,
  ...frame(KeyboardShortcutsSettingsPanelExamples.default, KeyboardShortcutsSettingsPanelExamples.EditShortcut),
};

export const ProjectDefaults = {
  name: "Project defaults",
  ...frame(ProjectDefaultsCardExamples.default, ProjectDefaultsCardExamples.Default),
};

export const AssignedShortcuts = {
  name: "Find shortcuts",
  ...variants(KeyboardShortcutsWidgetExamples.default, {
    "Assigned shortcuts": KeyboardShortcutsWidgetExamples.AssignedShortcuts,
    "Filtered resource": KeyboardShortcutsWidgetExamples.FilteredResource,
  }),
};
