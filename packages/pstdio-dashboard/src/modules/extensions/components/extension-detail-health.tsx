import { Button, HStack } from "@chakra-ui/react";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { AlertMessage, CopyButton } from "@pstdio/ui";
import { ArrowUpCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { loadErrorClipboardText, loadErrorField } from "./extension-load-error";

export interface ExtensionDetailHealthProps {
  extension: ProjectExtensionInstance;
  upgrading?: boolean;
  onUpgrade: () => void;
}

export const ExtensionDetailHealth = (props: ExtensionDetailHealthProps) => {
  const { extension, upgrading, onUpgrade } = props;
  const { t, i18n } = useTranslation("projects");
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
        <HStack gap="2xs" justifyContent="flex-end" flexWrap="wrap" minW="0">
          {extension.canUpgrade && (
            <Button onClick={onUpgrade} loading={upgrading} data-testid="extension-health-upgrade">
              <ArrowUpCircle size={12} />
              {t("projectSettings.extensionsPanel.upgrade.action")}
            </Button>
          )}
          <CopyButton
            size="2xs"
            text={() => loadErrorClipboardText(extension.lastError)}
            label={t("projectSettings.extensionsPanel.health.copyError")}
            data-testid="extension-copy-error"
          />
        </HStack>
      }
    >
      {loadErrorField(extension.lastError, "message") ?? t("projectSettings.extensionsPanel.health.unknownError")}
      {extension.lastLoadedAt
        ? ` · ${t("projectSettings.extensionsPanel.health.lastLoaded", {
            time: new Date(extension.lastLoadedAt).toLocaleString(i18n.resolvedLanguage),
          })}`
        : ""}
    </AlertMessage>
  );
};
