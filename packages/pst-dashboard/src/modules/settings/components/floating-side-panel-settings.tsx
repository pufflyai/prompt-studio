import { SettingsField } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { floatingSidePanelPreferences, type WorkbenchCore } from "@/workbench/public/index";
import { useWorkbenchStore } from "@/workbench/public/react";

export const FloatingSidePanelSettings = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const { t } = useTranslation("settings");
  const movement = useWorkbenchStore(workbench.preferences.store, () =>
    workbench.preferences.getValue(floatingSidePanelPreferences.movement) === "free" ? "free" : "snap",
  );
  return (
    <SettingsField
      field={{
        id: "floating-side-panel-movement",
        label: t("appearance.floatingPanelMovement"),
        type: "selection",
        value: movement,
        options: [
          { id: "snap", name: t("appearance.snapToAlignment") },
          { id: "free", name: t("appearance.moveFreely") },
        ],
        onChange: (value) => {
          if (value !== "snap" && value !== "free") return;
          return workbench.preferences.setValue(floatingSidePanelPreferences.movement, value, { scope: "user" });
        },
      }}
    />
  );
};
