import type { MarketplaceExtension, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { PstdioApiError } from "@pstdio/sdk/client";
import { installTargetSchema } from "pstdio-api-contracts";
import { createExtensionUpgradePool, extensionUpgradeNeedsReviewCode } from "pstdio-api-contracts/extension-host";
import { useTranslation } from "react-i18next";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { DirectReview } from "@/shared/extensions/direct-install";
import {
  useDirectInstall,
  useInstallMarketplaceExtension,
  useSetProjectExtensionEnabled,
  useUpgradeProjectExtension,
} from "@/shared/extensions/use-project-extensions";
import { classifyApiWrite } from "@/workbench/public/index";
import { confirmedExtensionEdits, marketplaceActionKey } from "./extension-actions";
import { useExtensionActions } from "./use-extension-actions";

const extensionSource = (id: string, label: string) => ({
  type: "extension",
  extensionId: "pstdio",
  id,
  label,
});

export const useExtensionPanelActions = (projectId: string | undefined, capacity?: number) => {
  const { t } = useTranslation("projects");
  const feedback = useExtensionActions(projectId);
  const upgrade = useUpgradeProjectExtension(projectId);
  const install = useInstallMarketplaceExtension(projectId);
  const direct = useDirectInstall(projectId);
  const toggle = useSetProjectExtensionEnabled(projectId);
  const handleUpgrade = (extension: ProjectExtensionInstance, pool?: ReturnType<typeof createExtensionUpgradePool>) =>
    feedback.run(
      extension.id,
      {
        running: t("projectSettings.extensionsPanel.feedback.upgradingButton"),
        failed: (error) =>
          error instanceof PstdioApiError && error.code === extensionUpgradeNeedsReviewCode
            ? t("projectSettings.extensionsPanel.upgrade.reviewNeeded")
            : t("projectSettings.extensionsPanel.upgrade.failed"),
      },
      (started) =>
        upgrade.mutateAsync({
          instanceId: extension.id,
          schedule:
            pool &&
            ((send) =>
              pool(() => {
                started();
                return send();
              })),
        }),
      {
        queuedLabel: pool && t("projectSettings.extensionsPanel.feedback.queued"),
        draft: { extension: extension.displayName, installName: extension.installName },
        source: extensionSource(`installed:${extension.id}`, extension.displayName),
        sourceCommand: (error) =>
          error instanceof PstdioApiError && error.code === extensionUpgradeNeedsReviewCode
            ? {
                id: dashboardCommandIds.openExtensions,
                args: { resolveInstanceId: extension.id, projectId },
                label: confirmedExtensionEdits(error)
                  ? t("projectSettings.extensionsPanel.upgrade.resolve", "Resolve")
                  : t("projectSettings.extensionsPanel.upgrade.chooseVersion", "Choose version"),
              }
            : { id: dashboardCommandIds.openExtensions },
      },
    );
  const handleUpgradeAll = (extensions: ProjectExtensionInstance[]) => {
    const pool = createExtensionUpgradePool(capacity);
    return feedback.runBatch(extensions, (extension) => handleUpgrade(extension, pool));
  };
  const handleToggle = (extension: ProjectExtensionInstance, enabled: boolean) =>
    feedback.run(
      extension.id,
      {
        running: t("projectSettings.extensionsPanel.feedback.updating", { name: extension.displayName }),
        failed: t("projectSettings.extensionsPanel.toggleErrorTitle"),
      },
      () => toggle.mutateAsync({ instanceId: extension.id, enabled }),
      {
        operation: "toggle",
        enabled,
        draft: { extension: extension.displayName, enabled },
        source: extensionSource(`installed:${extension.id}`, extension.displayName),
      },
    );
  const handleInstall = async (extension: MarketplaceExtension<true>, approval?: string) => {
    const id = extension.extensionId ?? extension.installName;
    const success = await feedback.run(
      marketplaceActionKey(extension.installName),
      {
        running: t("projectSettings.extensionsPanel.feedback.installingButton"),
        failed: t("projectSettings.extensionsPanel.marketplace.installFailed"),
      },
      () => {
        const expectedTarget = approval;
        approval = undefined;
        return install.mutateAsync({ id, expectedTarget });
      },
      {
        installedId: (result) => result.extension.id,
        handled: (error) => {
          if (!(error instanceof PstdioApiError) || error.code !== "extension_target_changed") return false;
          const target = installTargetSchema.safeParse(error.details).data;
          const token = target?.existing?.expectedTarget;
          if (!token || target?.id !== id) return false;
          feedback.setReplacement({
            name: extension.displayName,
            target: { ...target, displayName: extension.displayName },
            retry: () => handleInstall(extension, token),
          });
          return true;
        },
        draft: { extension: extension.displayName, installName: extension.installName },
        source: extensionSource(marketplaceActionKey(extension.installName), extension.displayName),
      },
    );
    if (success && feedback.getSnapshot().filters.browse) feedback.setFilters({ search: "" });
  };
  const handleDirectInstall = async (review: DirectReview) => {
    const { id, installName } = review.target;
    let rejected: PstdioApiError | undefined;
    const installed = await feedback.run(
      "$direct",
      {
        running: t("projectSettings.extensionsPanel.feedback.installingButton"),
        failed: t("projectSettings.extensionsPanel.marketplace.installFailed"),
      },
      () => direct.mutateAsync(review),
      {
        installedId: (result) => result.extension.id,
        draft: { extension: id, installName },
        // The review dialog retains the input and always inspects again before retry.
        handled: (error) => {
          if (
            !(error instanceof PstdioApiError) ||
            (error.code !== "github_timeout" && classifyApiWrite(error) === "unknown")
          )
            return false;
          rejected = error;
          return true;
        },
      },
    );
    if (installed) return;
    const failure = feedback.getSnapshot().actions.$direct;
    feedback.dismiss("$direct", failure);
    throw rejected ?? new Error(failure?.error ?? failure?.label ?? "Check the installation in System activity.");
  };
  return {
    ...feedback,
    handleDirectInstall,
    handleUpgrade,
    handleUpgradeAll,
    handleToggle,
    handleInstall,
  };
};
