import { Stack } from "@chakra-ui/react";
import { useThemePreference } from "@pstdio/ui";
import { ParamEditorRow, type SelectionParam } from "@pstdio/ui/param-editor";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WorkbenchCore } from "../../../workbench/model";
import { openRelatedResourcesPreference } from "../../../workbench/shell/resource-links/related-resource-previews";
import { DashboardLanguageSetting } from "./dashboard-language-setting";
import { SidePanelBubbleSettings } from "./side-panel-bubble-settings";

// Lists every registered theme, light themes first, like the Change Theme picker.
export const AppearanceSettingsPanel = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const [openRelated, setOpenRelated] = useState(
    () => workbench.preferences.getValue(openRelatedResourcesPreference) !== false,
  );
  useEffect(() => {
    const subscription = workbench.preferences.onDidChangeValue((name) => {
      if (name === openRelatedResourcesPreference) setOpenRelated(workbench.preferences.getValue(name) !== false);
    });
    return () => subscription.dispose();
  }, [workbench]);
  const { t } = useTranslation("settings");
  const { chosenThemePreference, themePreferences, setThemePreference } = useThemePreference();
  const themes = [...themePreferences].sort((a, b) => {
    if (a.mode !== b.mode) return a.mode === "light" ? -1 : 1;
    return (a.title ?? a.id).localeCompare(b.title ?? b.id);
  });
  const themeParam: SelectionParam = {
    id: "theme",
    name: t("appearance.theme"),
    description: t("appearance.themeHelper"),
    type: "selection",
    defaultValue: chosenThemePreference,
    options: themes.map((theme) => ({ id: theme.id, name: theme.title ?? theme.id })),
    searchable: themes.length > 5,
  };

  return (
    <Stack gap="0">
      <DashboardLanguageSetting workbench={workbench} />
      <ParamEditorRow
        fullWidth
        param={themeParam}
        onChange={(_id, value) => {
          if (typeof value === "string") setThemePreference(value);
        }}
      />
      <SidePanelBubbleSettings workbench={workbench} />
      <ParamEditorRow
        fullWidth
        param={{
          id: "open-related-resources",
          name: t("appearance.openRelatedResources"),
          description: t("appearance.openRelatedResourcesHelper"),
          type: "boolean",
          defaultValue: openRelated,
        }}
        onChange={(_id, value) => {
          if (typeof value !== "boolean") return;
          workbench.preferences.setValue(openRelatedResourcesPreference, value, { scope: "user" });
        }}
      />
    </Stack>
  );
};
