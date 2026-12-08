import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { useTranslation } from "react-i18next";
import { getDashboardLocalePreference } from "@/i18n/config";
import { DASHBOARD_LOCALES, isDashboardLocalePreference } from "@/i18n/languages";
import type { WorkbenchCore } from "@/workbench/public/index";

export const DashboardLanguageSetting = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const { t } = useTranslation("settings");

  return (
    <ParamEditorRow
      fullWidth
      param={{
        id: "language",
        name: t("appearance.language"),
        description: t("appearance.languageHelper"),
        type: "selection",
        defaultValue: getDashboardLocalePreference(),
        options: [
          { id: "system", name: t("appearance.systemLanguage") },
          ...Object.entries(DASHBOARD_LOCALES).map(([id, name]) => ({ id, name })),
        ],
      }}
      onChange={(_id, value) => {
        if (isDashboardLocalePreference(value))
          void workbench.preferences.setValue("dashboard.locale", value, { scope: "user" });
      }}
    />
  );
};
