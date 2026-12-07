import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { AlertMessage, CopyButton } from "@pstdio/ui";
import { ArrowUpCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";
import { loadErrorClipboardText, loadErrorField } from "./extension-load-error";

export interface ExtensionDetailHealthProps {
  extension: ProjectExtensionInstance;
  upgrading?: boolean;
  onUpgrade: () => void;
}

export const ExtensionDetailHealth = (props: ExtensionDetailHealthProps) => {
  const { extension, upgrading, onUpgrade } = props;
  const { t } = useTranslation("projects");
  const code = loadErrorField(extension.lastError, "code");
  const incompatible = code === "extension_manifest_unsupported_api_version";

  return (
    <AlertMessage
      status="error"
      title={
        incompatible
          ? t("projectSettings.extensionsPanel.health.incompatibleVersions")
          : (code ?? t("projectSettings.extensionsPanel.status.error"))
      }
      data-testid="extension-detail-health"
      endElement={
        <div
          className="dashboard-row"
          style={{ gap: "var(--pstdio-space-xs)", justifyContent: "flex-end", flexWrap: "wrap", minWidth: 0 }}
        >
          {extension.canUpgrade && (
            <BusyButton onClick={onUpgrade} data-testid="extension-health-upgrade" busy={upgrading}>
              <ArrowUpCircle size={12} />
              {t("projectSettings.extensionsPanel.upgrade.action")}
            </BusyButton>
          )}
          <CopyButton
            size="2xs"
            text={() => loadErrorClipboardText(extension.lastError)}
            label={t("projectSettings.extensionsPanel.health.copyError")}
            data-testid="extension-copy-error"
          />
        </div>
      }
    >
      {loadErrorField(extension.lastError, "message") ?? t("projectSettings.extensionsPanel.health.unknownError")}
      {extension.lastLoadedAt
        ? ` · ${t("projectSettings.extensionsPanel.health.lastLoaded", {
            time: new Date(extension.lastLoadedAt).toLocaleString(),
          })}`
        : ""}
    </AlertMessage>
  );
};
