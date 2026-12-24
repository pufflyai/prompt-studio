import { SettingsField, SettingsGroup, useThemePreference } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import type { WorkbenchCore } from "@/workbench/public/index";
import { DashboardLanguageSetting } from "./dashboard-language-setting";
import { FloatingSidePanelSettings } from "./floating-side-panel-settings";

// Lists every registered theme, light themes first, like the Change Theme picker.
export const AppearanceSettingsPanel = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const { t } = useTranslation("settings");
  const { chosenThemePreference, themePreferences, setThemePreference } = useThemePreference();
  const themes = [...themePreferences].sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === "light" ? -1 : 1;
    return (a.title ?? a.id).localeCompare(b.title ?? b.id);
  });
  return (
    <SettingsGroup>
      <DashboardLanguageSetting workbench={workbench} />
      <SettingsField
        field={{
          id: "theme",
          label: t("appearance.theme"),
          description: t("appearance.themeHelper"),
          type: "selection",
          value: chosenThemePreference,
          options: themes.map((theme) => ({ id: theme.id, name: theme.title ?? theme.id })),
          searchable: themes.length > 5,
          onChange: setThemePreference,
        }}
      />
      <FloatingSidePanelSettings workbench={workbench} />
    </SettingsGroup>
  );
};
