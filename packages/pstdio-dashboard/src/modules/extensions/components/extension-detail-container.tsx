import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import { Checkbox, DeleteConfirmationModal } from "@pstdio/ui";
import type { AgentInfo } from "pstdio-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { useActionError } from "@/shared/components/use-action-error";
import { executeExtensionCommandValue } from "@/shared/extensions/api";
import { useProjectedAutomationPreferences } from "@/shared/extensions/automation-preferences";
import { saveExtensionFile } from "@/shared/extensions/save-extension-file";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import {
  useExtensionContributions,
  useProjectExtensionSettings,
  useReloadProjectExtension,
  useSetExtensionAutomationEnabled,
  useUninstallProjectExtension,
  useUpdateProjectExtensionSetting,
} from "@/shared/extensions/use-project-extensions";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useExtensionProcessEnvironment } from "../data/use-extension-process-environment";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionDetail } from "./extension-detail";
import { unavailableExtensionHarnesses } from "./extension-harness-availability";
import { ExtensionSettingsViews } from "./extension-settings-views";

interface ExtensionDetailContainerProps {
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
  settingsInput?: WorkbenchPanelRenderInput;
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
  const settingsPanels =
    metadata?.settingsPanels.filter(
      (panel) => panel.extensionId === extension.extensionId && panel.slot.id === "extension.settings",
    ) ?? [];
  const { t } = useTranslation("projects");
  const setAutomationEnabled = useSetExtensionAutomationEnabled(projectId);
  const settingTarget = { projectId, instanceId: extension.id, installedExtensionId: extension.installedExtensionId };
  const settingsQuery = useProjectExtensionSettings(settingTarget);
  const environmentPermission = useExtensionProcessEnvironment(
    projectId,
    extension.extensionId,
    !extension.processEnvironment?.length,
  );
  // The per-extension endpoint documents contributions even while the extension
  // is disabled, unlike the workbench metadata which only covers enabled ones.
  const contributionsQuery = useExtensionContributions(projectId, extension.id);
  const updateSetting = useUpdateProjectExtensionSetting(projectId);
  const reload = useReloadProjectExtension(projectId);
  const uninstall = useUninstallProjectExtension(projectId);
  const [exporting, setExporting] = useState(false);
  const handleExport = async () => {
    if (!projectId || exporting) return;
    setExporting(true);
    clearError();
    try {
      const stream = await getApiClient().extensions.export(projectId, extension.id);
      await saveExtensionFile({
        data: await new Response(stream).arrayBuffer(),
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
  const automationPreferences = useProjectedAutomationPreferences(projectId, contributions?.automations);
  const automations = automationPreferences.rows.filter(
    (automation) => automation.extensionId === extension.extensionId,
  );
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
        exporting={exporting}
        onExport={projectId ? () => void handleExport() : undefined}
        workbench={settingsInput?.workbench}
        projectId={projectId}
        extension={extension}
        hasStaleEnvironmentGrant={environmentPermission.data?.stale}
        metadata={contributions}
        unavailableHarnesses={unavailableExtensionHarnesses(
          extension,
          contributionsQuery.isSuccess ? contributions?.harnesses : undefined,
          agents,
        )}
        automations={automations}
        diagnostics={diagnostics}
        settings={settingsQuery.data?.settings ?? []}
        settingsViews={
          settingsInput && settingsPanels.length ? (
            <ExtensionSettingsViews input={settingsInput} panels={settingsPanels} />
          ) : undefined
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
        togglingAutomation={automationPreferences.instances.has(extension.id)}
        onToggle={props.onToggle}
        onToggleAutomation={(automation, enabled) =>
          setAutomationEnabled.mutate(
            { instanceId: extension.id, automationId: automation.id, enabled },
            { onError: (error) => showError({ title: error.message }) },
          )
        }
        executeOptionCommand={(commandId, params, signal) => {
          if (!projectId) return Promise.reject(new Error("Setting options need a project."));
          return executeExtensionCommandValue(projectId, commandId, params, signal);
        }}
        onChangeSetting={(key, value) => {
          clearError();
          const setting = settingsQuery.data?.settings.find((record) => record.key === key);
          if (!setting) return;
          updateSetting.mutate(
            { target: settingTarget, setting: { key, scope: setting.scope, extensionId: setting.extensionId }, value },
            { onError: (error) => showError({ title: error.message }) },
          );
        }}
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
        confirmDisabled={props.sourceChanging}
        headline={t("projectSettings.extensionsPanel.deleteConfirm.headline")}
        notificationText={t(
          extension.scope === "global"
            ? "projectSettings.extensionsPanel.deleteConfirm.notificationShared"
            : "projectSettings.extensionsPanel.deleteConfirm.notification",
          { name: extension.displayName },
        )}
        buttonText={t("projectSettings.extensionsPanel.deleteConfirm.button")}
      >
        {errorNotice}
        <Checkbox checked={deleteUserData} onCheckedChange={(details) => setDeleteUserData(details.checked === true)}>
          {t("projectSettings.extensionsPanel.deleteConfirm.deleteDataLabel")}
        </Checkbox>
      </DeleteConfirmationModal>
    </>
  );
};
