import { SettingsField } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { getDashboardLocalePreference } from "@/i18n/config";
import { DASHBOARD_LOCALES, isDashboardLocalePreference } from "@/i18n/languages";
import { runUserAction, type WorkbenchCore } from "@/workbench/public/index";

export const DashboardLanguageSetting = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const { t } = useTranslation("settings");

  return (
    <SettingsField
      field={{
        id: "language",
        label: t("appearance.language"),
        description: t("appearance.languageHelper"),
        type: "selection",
        value: getDashboardLocalePreference(),
        options: [
          { id: "system", name: t("appearance.systemLanguage") },
          ...Object.entries(DASHBOARD_LOCALES).map(([id, name]) => ({ id, name })),
        ],
        onChange: (value) => {
          if (!isDashboardLocalePreference(value)) return;
          return runUserAction(workbench, t("appearance.language"), () =>
            workbench.preferences.setValue("dashboard.locale", value, { scope: "user" }),
          );
        },
      }}
    />
  );
};
