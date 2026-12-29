import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { Checkbox, DeleteConfirmationModal } from "@pstdio/ui";
import type { AgentInfo } from "pst-api-contracts";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { useActionError } from "@/shared/components/use-action-error";
import { saveExtensionFile } from "@/shared/extensions/save-extension-file";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import {
  useExtensionContributions,
  useExtensionRelease,
  useReloadProjectExtension,
  useUninstallProjectExtension,
} from "@/shared/extensions/use-project-extensions";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useWorkbenchStore, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { registerConnectionRemoval } from "../extension-connection-removal";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionDetail } from "./extension-detail";
import { unavailableExtensionHarnesses } from "./extension-harness-availability";

interface ExtensionDetailContainerProps {
  registry?: { url: string; extensionId: string };
  projectId: string | undefined;
  action?: ExtensionActionState;
  sourceChanging?: boolean;
  onUpgrade: () => void;
  onToggle: (enabled: boolean) => void;
  onDismissAction: (action: ExtensionActionState) => void;
  onRetryAction: () => void;
  extension: ProjectExtensionInstance;
  metadata: DashboardExtensionMetadata | undefined;
  agents?: AgentInfo[];
  onBack: () => void;
  settingsInput: WorkbenchPanelRenderInput;
}

export const ExtensionDetailContainer = (props: ExtensionDetailContainerProps) => {
  const {
    projectId,
    extension,
    metadata,
    agents,
    onBack,
    settingsInput,
    action,
    onUpgrade,
    onDismissAction,
    onRetryAction,
  } = props;
  const toggleAction = action?.operation === "toggle" ? action : undefined;
  const upgradeAction = toggleAction ? undefined : action;
  const { showError, errorNotice, clearError } = useActionError();
  const { workbench } = settingsInput;
  const removalPanelId = `${extension.id}.connection-removal`;
  const panelId = useWorkbenchStore(
    workbench.settings.store,
    () =>
      workbench.settings
        .listPanels()
        .find(
          (panel) =>
            panel.kind === "view" &&
            panel.extension?.id === extension.extensionId &&
            extension.enabled !== (panel.id === removalPanelId) &&
            !panel.parentPanelId &&
            workbench.context.matches(panel.when),
        )?.id,
  );
  const { t } = useTranslation("projects");
  // The per-extension endpoint documents contributions even while the extension
  // is disabled, unlike the workbench metadata which only covers enabled ones.
  const contributionsQuery = useExtensionContributions(projectId, extension.id);
  const definitions = contributionsQuery.data?.connections;
  const release = useExtensionRelease(projectId, extension);
  const { displayName, enabled, extensionId } = extension;
  const hasActiveOwner = metadata?.extensions.some((owner) => owner.id === extensionId);
  useEffect(() => {
    if (!projectId || enabled || hasActiveOwner || !definitions?.length) return;
    const registration = registerConnectionRemoval(workbench, {
      id: removalPanelId,
      extension: { id: extensionId, title: displayName },
      projectId,
      definitions,
    });
    return () => registration.release();
  }, [workbench, projectId, enabled, extensionId, displayName, removalPanelId, hasActiveOwner, definitions]);
  const reload = useReloadProjectExtension(projectId);
  const uninstall = useUninstallProjectExtension(projectId);
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    if (!projectId || exporting) return;
    setExporting(true);
    clearError();
    try {
      const bytes = await getApiClient().extensions.export(projectId, extension.id);
      await saveExtensionFile({
        data: bytes,
        name: `${extension.extensionId}-${extension.version ?? "export"}.zip`,
        mimeType: "application/zip",
      });
    } catch (error) {
      showError({
        title: t("projectSettings.extensionsPanel.detail.exportFailed"),
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setExporting(false);
    }
  };
  const [confirmingUninstall, setConfirmingUninstall] = useState(false);
  const [deleteUserData, setDeleteUserData] = useState(false);

  const contributions = contributionsQuery.data;
  const diagnostics = (metadata?.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.extensionId === extension.extensionId,
  );

  // Reloading validates the source waiting on disk, then adopts it.
  const handleReload = () => {
    clearError();
    reload.mutate(
      {
        instanceId: extension.id,
        title: `${t("projectSettings.extensionsPanel.reload.action")} ${extension.displayName}`,
      },
      {
        onSuccess: (updated) => {
          if (updated.status !== "loaded") showError({ title: t("projectSettings.extensionsPanel.reload.failed") });
        },
        onError: (error) =>
          showError({ title: t("projectSettings.extensionsPanel.reload.failed"), description: error.message }),
      },
    );
  };

  const handleUninstall = async () => {
    clearError();
    try {
      await uninstall.mutateAsync({
        instanceId: extension.id,
        title: `${t("projectSettings.extensionsPanel.deleteConfirm.button")} ${extension.displayName}`,
        deleteUserData,
      });
      onBack();
    } catch (error) {
      showError({
        title: t("projectSettings.extensionsPanel.deleteErrorTitle"),
        description: error instanceof Error ? error.message : t("projectSettings.extensionsPanel.deleteError"),
      });
      throw error;
    }
  };

  return (
    <>
      <ExtensionDetail
        registry={props.registry}
        exporting={exporting}
        onExport={projectId ? () => void handleExport() : undefined}
        workbench={workbench}
        projectId={projectId}
        extension={extension}
        // A read can finish after an upgrade the inventory has not shown yet; a failed refresh shows no date.
        releasedAt={
          !release.releaseUnavailable && release.data?.version === extension.version
            ? release.data?.publishedAt
            : undefined
        }
        metadata={contributions}
        unavailableHarnesses={unavailableExtensionHarnesses(
          extension,
          contributionsQuery.isSuccess ? contributions?.harnesses : undefined,
          agents,
        )}
        diagnostics={diagnostics}
        onConfigure={
          panelId
            ? () => void workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId })
            : undefined
        }
        reloading={reload.isPending}
        sourceChanging={props.sourceChanging}
        upgrading={upgradeAction?.status === "running" || upgradeAction?.status === "queued"}
        actionFeedback={!confirmingUninstall && errorNotice}
        upgradeAction={upgradeAction}
        onDismissUpgrade={onDismissAction}
        toggleAction={toggleAction}
        onDismissToggle={toggleAction && (() => onDismissAction(toggleAction))}
        onRetryToggle={onRetryAction}
        onRetryUpgrade={upgradeAction?.status === "error" ? onRetryAction : undefined}
        uninstalling={uninstall.isPending}
        onToggle={props.onToggle}
        onReload={handleReload}
        onUpgrade={onUpgrade}
        onUninstall={() => {
          clearError();
          setConfirmingUninstall(true);
        }}
      />
      <DeleteConfirmationModal
        open={confirmingUninstall}
        onClose={() => {
          setConfirmingUninstall(false);
          setDeleteUserData(false);
        }}
        onDelete={handleUninstall}
        confirmDisabled={props.sourceChanging || Boolean(extension.sourceRestriction)}
        headline={t("projectSettings.extensionsPanel.deleteConfirm.headline")}
        notificationText={t(
          extension.scope === "global"
            ? "projectSettings.extensionsPanel.deleteConfirm.notificationShared"
            : "projectSettings.extensionsPanel.deleteConfirm.notification",
          { name: extension.displayName },
        )}
        buttonText={t("projectSettings.extensionsPanel.deleteConfirm.button")}
      >
        {!extension.choiceRestriction &&
          t(
            extension.enabled
              ? "projectSettings.extensionsPanel.detail.disableInstead"
              : "projectSettings.extensionsPanel.detail.alreadyDisabled",
          )}
        {errorNotice}
        <Checkbox checked={deleteUserData} onCheckedChange={(details) => setDeleteUserData(details.checked === true)}>
          {t("projectSettings.extensionsPanel.deleteConfirm.deleteDataLabel")}
        </Checkbox>
      </DeleteConfirmationModal>
    </>
  );
};
