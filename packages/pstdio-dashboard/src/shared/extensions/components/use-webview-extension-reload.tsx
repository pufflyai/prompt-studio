import { canonicalExtensionId, type ExtensionReloadTarget } from "pstdio-api-contracts/extension-host";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useProjectExtensions, useReloadProjectExtension } from "../use-project-extensions";
import { ExtensionReloadBanner } from "./extension-reload-banner";

type ReloadNotice = ExtensionReloadTarget & { error?: string; reloaded?: boolean };

export const useWebviewExtensionReload = (projectId?: string, restoreViewFocus?: () => void) => {
  const { t } = useTranslation("projects");
  const reload = useReloadProjectExtension(projectId);
  const [targets, setTargets] = useState<ReloadNotice[]>([]);
  const required = targets[0];
  // A working frame does not need marketplace discovery. Recovery needs current source policy.
  const inventory = useProjectExtensions(required ? projectId : undefined);
  const extension =
    required &&
    inventory.data?.extensions.find(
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
  else if (!inventory.isLoading && (!extension || extension.sourceRestriction))
    detail = t("projectSettings.extensionsPanel.reload.unavailableHint");
  const reloadExtension = () => {
    if (!required || required.reloaded || !extension || extension.sourceRestriction || reload.isPending) return;
    const updateNotice = (notice: ReloadNotice) =>
      setTargets((latest) => latest.map((target) => (target === required ? notice : target)));
    const showError = (error: string) => updateNotice({ ...required, error });
    reload.mutate(
      { instanceId: extension.id, title: `${reloadLabel} · ${extension.displayName}` },
      {
        onSuccess: (updated) => {
          if (updated.status !== "loaded") {
            const error = updated.lastError?.message;
            showError(typeof error === "string" ? error : t("projectSettings.extensionsPanel.reload.errorDetail"));
            return;
          }
          updateNotice({ ...required, reloaded: true, error: undefined });
        },
        onError: (error) => showError(error.message),
      },
    );
  };

  const dismiss = () => {
    if (reload.isPending) return;
    restoreViewFocus?.();
    setTargets((latest) => (latest[0] === required ? latest.slice(1) : latest));
  };

  return {
    dismiss,
    requireReload: (target: ExtensionReloadTarget) =>
      setTargets((latest) => {
        const waiting = latest[0]?.reloaded ? latest.slice(1) : latest;
        const existing = waiting.some(
          ({ extensionId, instanceId }) => extensionId === target.extensionId && instanceId === target.instanceId,
        );
        return existing ? waiting : [...waiting, target];
      }),
    notice: required && (
      <ExtensionReloadBanner
        title={title}
        detail={detail}
        reloadLabel={reloadLabel}
        dismissLabel={t("projectSettings.extensionsPanel.feedback.dismiss")}
        pending={reload.isPending}
        reloaded={required.reloaded}
        onReload={!required.reloaded && extension && !extension.sourceRestriction ? reloadExtension : undefined}
        onDismiss={dismiss}
      />
    ),
  };
};
