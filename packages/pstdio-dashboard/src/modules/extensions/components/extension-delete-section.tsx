import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { Separator as SdkSeparator } from "@ui-sdk/react/separator";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";

interface ExtensionDeleteSectionProps {
  scope: ProjectExtensionInstance["scope"];
  uninstalling?: boolean;
  disabled?: boolean;
  onUninstall: () => void;
}

export const ExtensionDeleteSection = ({ scope, uninstalling, disabled, onUninstall }: ExtensionDeleteSectionProps) => {
  const { t } = useTranslation("projects");
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-2xl)" }}>
      <SdkSeparator style={{ borderColor: "var(--pstdio-border-subtle)" }} />
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-xs)", paddingInline: "var(--pstdio-space-2xl)" }}
      >
        <p
          className="dashboard-label-caption"
          style={{
            fontWeight: 500,
            color: "var(--pstdio-fg-disabled)",
            textTransform: "uppercase",
            letterSpacing: "0.06em",
          }}
        >
          {t("projectSettings.extensionsPanel.detail.dangerZone")}
        </p>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
          <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
            {t(
              scope === "global"
                ? "projectSettings.extensionsPanel.detail.deleteHintShared"
                : "projectSettings.extensionsPanel.detail.deleteHint",
            )}
          </p>
          <BusyButton
            onClick={onUninstall}
            disabled={disabled}
            data-testid="extension-delete"
            data-size="xs"
            data-variant="destructive"
            busy={uninstalling}
          >
            <Trash2 size={12} />
            {t("projectSettings.extensionsPanel.delete")}
          </BusyButton>
        </div>
      </div>
    </div>
  );
};
