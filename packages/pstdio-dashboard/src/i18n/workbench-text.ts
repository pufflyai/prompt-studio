import i18n from "./config";

export const workbenchText = i18n.getFixedT(null, "workbench");

const commandGroups = new Map([
  ["Appearance", "appearance"],
  ["Commands", "commands"],
  ["Extensions", "extensions"],
  ["Layout", "layout"],
  ["Navigation", "navigation"],
  ["Panels and tabs", "panelsAndTabs"],
  ["Resources", "resources"],
  ["System activity", "systemActivity"],
  ["Terminal", "terminal"],
  ["Workbench", "workbench"],
]);

export const workbenchCommandGroup = (group: string) => {
  const key = commandGroups.get(group);
  return key ? workbenchText(key) : group;
};

export const workbenchNavigationName = (name: string) => (i18n.resolvedLanguage === "en" ? name.toLowerCase() : name);
