import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { useTranslation } from "react-i18next";

interface ExtensionManagementNoticeProps {
  extension: Pick<ProjectExtensionInstance, "choiceRestriction" | "sourceRestriction">;
}

export const ExtensionManagementNotice = (props: ExtensionManagementNoticeProps) => {
  const { extension } = props;
  const { t } = useTranslation("projects");
  const restriction = extension.choiceRestriction ?? extension.sourceRestriction;
  if (!restriction) return null;
  let message = t("projectSettings.extensionsPanel.management.source");
  if (restriction === "policy-unavailable") message = t("projectSettings.extensionsPanel.management.unavailable");
  else if (extension.choiceRestriction) message = t("projectSettings.extensionsPanel.management.required");
  return (
    <p
      data-testid="extension-management-notice"
      className="dashboard-label-caption"
      style={{ color: "var(--ui-muted-foreground)" }}
    >
      {message}
    </p>
  );
};
