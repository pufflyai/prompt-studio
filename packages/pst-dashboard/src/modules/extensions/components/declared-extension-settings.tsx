import { Button } from "@chakra-ui/react";
import { AlertMessage, EmptyState, SettingsContentSkeleton } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useActionError } from "@/shared/components/use-action-error";
import { executeExtensionCommandValue } from "@/shared/extensions/api";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";
import {
  useEnabledProjectExtension,
  useProjectExtensionSettings,
  useUpdateProjectExtensionSetting,
} from "@/shared/extensions/use-project-extensions";
import { ExtensionSettingsForm } from "./extension-settings-form";

interface DeclaredExtensionSettingsProps {
  projectId: string;
  extensionId: string;
  keys: string[];
  openSetup?: () => Promise<unknown>;
}

export const DeclaredExtensionSettings = ({
  projectId,
  extensionId,
  keys,
  openSetup,
}: DeclaredExtensionSettingsProps) => {
  const { t } = useTranslation("projects");
  const { inventory, extension } = useEnabledProjectExtension(projectId, extensionId);
  const target = { projectId, instanceId: extension?.id, installedExtensionId: extension?.installedExtensionId };
  const query = useProjectExtensionSettings(target);
  const update = useUpdateProjectExtensionSetting(projectId);
  const { showError, errorNotice, clearError } = useActionError();
  const error = inventory.error ?? query.error;
  if (error)
    return (
      <AlertMessage status="error" dismissible={false} title={error instanceof Error ? error.message : String(error)} />
    );
  if (!inventory.data || query.isLoading) return <SettingsContentSkeleton />;
  const settings = query.data?.settings;
  if (!extension || !settings?.some((setting) => keys.includes(setting.key)))
    return <EmptyState title={t("projectSettings.extensionsPanel.detail.noSettings")} />;
  return (
    <>
      {errorNotice}
      {openSetup && (
        <Button size="sm" onClick={() => void openSetup().catch((error: Error) => showError({ title: error.message }))}>
          Open project setup
        </Button>
      )}
      <ExtensionSettingsForm
        settings={settings}
        visibleKeys={keys}
        resolveString={createExtensionStringResolver(getRuntimeCollections(), projectId)}
        executeOptionCommand={(commandId, params, signal) =>
          executeExtensionCommandValue(projectId, commandId, params, signal)
        }
        onChangeSetting={(key, value) => {
          const setting = settings.find((record) => record.key === key);
          if (!setting) return;
          clearError();
          update.mutate(
            { target, setting: { key, scope: setting.scope, extensionId }, value },
            { onError: (error) => showError({ title: error.message }) },
          );
        }}
      />
    </>
  );
};
