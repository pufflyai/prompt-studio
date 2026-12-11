import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { canonicalExtensionId, type ExtensionReloadTarget } from "pstdio-api-contracts/extension-host";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useReloadProjectExtension } from "../use-project-extensions";
import { ExtensionReloadBanner } from "./extension-reload-banner";

export const useWebviewExtensionReload = (projectId?: string, extensions?: ProjectExtensionInstance[]) => {
  const { t } = useTranslation("projects");
  const reload = useReloadProjectExtension(projectId);
  const [required, setRequired] = useState<ExtensionReloadTarget & { error?: string; reloaded?: boolean }>();
  const extension =
    required &&
    extensions?.find(
      ({ id, enabled, extensionId }) =>
        enabled && id === required.instanceId && canonicalExtensionId(extensionId) === required.extensionId,
    );
  const name = extension?.displayName ?? required?.extensionId;
  const reloadLabel = t("projectSettings.extensionsPanel.reload.extension");
  let title = t("projectSettings.extensionsPanel.reload.requiredTitle", { name });
  let detail = required?.error;
  if (required?.reloaded) title = t("projectSettings.extensionsPanel.reload.reloadedTitle", { name });
  else if (required?.error) title = t("projectSettings.extensionsPanel.reload.errorTitle", { name });
  if (required?.reloaded) detail = t("projectSettings.extensionsPanel.reload.retryHint");
  else if (extension?.sourceRestriction === "team-managed")
    detail = t("projectSettings.extensionsPanel.reload.managedHint");
  else if (!extension || extension.sourceRestriction)
    detail = t("projectSettings.extensionsPanel.reload.unavailableHint");
  const reloadExtension = () => {
    if (!required || required.reloaded || !extension || extension.sourceRestriction || reload.isPending) return;
    const showError = (error: string) =>
      setRequired((latest) => (latest === required ? { ...required, error } : latest));
    reload.mutate(
      { instanceId: extension.id, title: `${reloadLabel} · ${extension.displayName}` },
      {
        onSuccess: (updated) => {
          if (updated.status !== "loaded") {
            const error = updated.lastError?.message;
            showError(typeof error === "string" ? error : t("projectSettings.extensionsPanel.reload.errorDetail"));
            return;
          }
          setRequired((latest) => (latest === required ? { ...required, reloaded: true, error: undefined } : latest));
        },
        onError: (error) => showError(error.message),
      },
    );
  };

  const dismiss = () => {
    if (!reload.isPending) setRequired(undefined);
  };

  return {
    dismiss,
    requireReload: (target: ExtensionReloadTarget) =>
      setRequired((latest) =>
        latest?.extensionId === target.extensionId && latest.instanceId === target.instanceId && !latest.reloaded
          ? latest
          : target,
      ),
    notice: required && (
      <ExtensionReloadBanner
        title={title}
        detail={detail}
        reloadLabel={reloadLabel}
        pending={reload.isPending}
        reloaded={required.reloaded}
        onReload={!required.reloaded && extension && !extension.sourceRestriction ? reloadExtension : undefined}
        onDismiss={dismiss}
      />
    ),
  };
};
