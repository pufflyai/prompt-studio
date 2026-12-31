import { Box, Button, HStack, Text } from "@chakra-ui/react";
import { workbenchCommands } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { CloudAlert, CloudCheck, CloudDownload, CloudOff, type LucideIcon, RefreshCw } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { getCollection } from "@/lib/sync/collections";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { useProjectSetupPending } from "@/shared/projects/project-setup-requests";
import { isDefaultWorkspaceOnThisDevice, workspaceState } from "@/shared/workspaces/workspace-state";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { useCloudProjectStates } from "../data/cloud-project-states";
import { CloudOnlineDevices } from "./cloud-online-devices";
import { CloudReturnActions } from "./cloud-return-actions";
import { CloudSyncActivity } from "./cloud-sync-activity";

const watchConnectivity = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

export const useCloudProjectStatus = (projectId?: string) => {
  useCollectionSelection({ tables: ["workspaces"] });
  const workspace = [...getCollection("workspaces").state.values()].find(
    (row) => row.project_id === projectId && isDefaultWorkspaceOnThisDevice(row),
  );
  const params = workspace?.provider_params_json as
    | { toolSetupError?: string; toolProvisionError?: string }
    | undefined;
  const setupError =
    workspace?.setup_error ??
    (workspace?.provider_error_json as { message?: string } | undefined)?.message ??
    params?.toolSetupError ??
    params?.toolProvisionError;
  const { sync, error } = useCloudProjectStates(projectId ? [projectId] : [])(projectId ?? "");
  const setupPending = useProjectSetupPending(projectId);
  const browserOnline = useSyncExternalStore(
    watchConnectivity,
    () => navigator.onLine,
    () => true,
  );
  // The first download stays incomplete even if the relay disconnects. Missing owners
  // have no connection yet and cannot say whether the relay is reachable.
  const interrupted =
    sync?.state === "first-download-incomplete" &&
    sync.sources?.some((source) => source.id === "core" && source.canRetry && !source.connected);
  const online = browserOnline && !interrupted;
  return {
    sync: online || !sync ? sync : { ...sync, state: "offline" as const, sources: browserOnline ? sync.sources : [] },
    online,
    error,
    setupPending,
    setupError: typeof setupError === "string" ? setupError : undefined,
    settingUp: Boolean(setupPending || (sync?.offlineReady && (!workspace || workspaceState(workspace) !== "ready"))),
  };
};

export interface CloudStatusPresentation {
  label: string;
  icon: LucideIcon;
  color: string;
}

export const useCloudStatusPresentation = ({
  sync: state,
  online,
  error,
  setupError,
  settingUp,
}: ReturnType<typeof useCloudProjectStatus>): CloudStatusPresentation => {
  const { t } = useTranslation("projects");
  if (!online)
    return { label: t("cloudStatus.offline", { defaultValue: "Offline" }), icon: CloudOff, color: "fg.muted" };
  if (error || state?.away?.state === "held" || state?.replaced?.total)
    return {
      label: t("cloudStatus.attention", { defaultValue: "Sync needs attention" }),
      icon: CloudAlert,
      color: "fg.warning",
    };
  if (setupError)
    return {
      label: t("cloudStatus.setupFailed", { defaultValue: "Project setup needs attention" }),
      icon: CloudAlert,
      color: "fg.warning",
    };
  if (settingUp)
    return {
      label: t("cloudStatus.preparing", { defaultValue: "Preparing project" }),
      icon: RefreshCw,
      color: "fg.info",
    };
  switch (state?.state) {
    case "synced":
      return { label: t("cloudStatus.synced", { defaultValue: "Synced" }), icon: CloudCheck, color: "fg.success" };
    case "offline":
      return { label: t("cloudStatus.offline", { defaultValue: "Offline" }), icon: CloudOff, color: "fg.muted" };
    case "needs-attention":
      return {
        label: t("cloudStatus.attention", { defaultValue: "Sync needs attention" }),
        icon: CloudAlert,
        color: "fg.warning",
      };
    case "waiting-to-sync":
      return { label: t("cloudStatus.syncing", { defaultValue: "Syncing" }), icon: RefreshCw, color: "fg.info" };
    default:
      return {
        label: t("cloudStatus.downloading", { defaultValue: "Downloading project" }),
        icon: CloudDownload,
        color: "fg.info",
      };
  }
};

export const CloudStatusLabel = ({ label, icon: Icon, color }: CloudStatusPresentation) => (
  <HStack gap="xs" minW="0">
    <Box color={color} display="flex" flexShrink="0">
      <Icon size={14} aria-hidden />
    </Box>
    <Text textStyle="label/XS" truncate>
      {label}
    </Text>
  </HStack>
);

interface CloudProjectSyncProps {
  ctx: WorkbenchModuleContext;
  projectId: string;
  status: ReturnType<typeof useCloudProjectStatus>;
}

/** What syncing the project does now, and what the person can do about it. */
export const CloudProjectSync = ({ ctx, projectId, status }: CloudProjectSyncProps) => {
  const { t } = useTranslation("projects");
  const { sync, error, setupError, settingUp, setupPending } = status;
  const retrySetup = setupError || (settingUp && !setupPending);
  const retry = useMutation({
    mutationFn: async () => {
      if (retrySetup) {
        await ctx.commands.executeCommand(workbenchCommands.retryProjectSetup.id, undefined, { projectId });
      } else {
        await getApiClient().account.retryProjectSync(projectId);
      }
    },
  });

  const retryTools = useMutation({
    mutationFn: () => getApiClient().account.retryProjectSyncSource(projectId, "publications"),
  });

  const download = sync?.download;

  return (
    <>
      {download && download.total !== null && download.completed < download.total && (
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          {t("cloudStatus.downloadProgress", {
            defaultValue: "{{completed}} of {{total}} documents downloaded",
            ...download,
          })}
        </Text>
      )}
      {sync?.away?.state === "held" && <CloudReturnActions projectId={projectId} changes={sync.away} />}
      {sync?.replaced && sync.replaced.total > 0 && (
        <CloudReturnActions projectId={projectId} changes={sync.replaced} />
      )}
      {(setupError || error) && <AlertMessage compact status="error" title={setupError ?? error ?? ""} />}
      {sync?.toolSetup?.state === "setting-up" && (
        <Text color="fg.muted">{t("cloudStatus.settingUpTools", { defaultValue: "Setting up project tools" })}</Text>
      )}
      {sync?.toolSetup?.state === "needs-attention" && (
        <>
          <Text color="fg.muted">{sync.toolSetup.error}</Text>
          <Button size="sm" variant="outline" loading={retryTools.isPending} onClick={() => retryTools.mutate()}>
            {t("cloudStatus.retryTools", { defaultValue: "Retry tool setup" })}
          </Button>
        </>
      )}
      {(retry.error || retryTools.error) && (
        <AlertMessage compact status="error" title={(retry.error ?? retryTools.error)?.message ?? ""} />
      )}
      {(retrySetup || error || sync?.state === "needs-attention" || sync?.state === "offline") && (
        <Button size="sm" variant="outline" loading={retry.isPending} onClick={() => retry.mutate()}>
          {retrySetup
            ? t("cloudStatus.retrySetup", { defaultValue: "Retry project setup" })
            : t("cloudStatus.retry", { defaultValue: "Retry sync" })}
        </Button>
      )}
      <CloudOnlineDevices state={sync?.state} />
      <CloudSyncActivity projectId={projectId} sources={sync?.sources ?? []} />
    </>
  );
};
