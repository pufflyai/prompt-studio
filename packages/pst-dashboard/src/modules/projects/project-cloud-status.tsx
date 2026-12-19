import { Box, Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { workbenchCommands } from "@pstdio/sdk/extensions";
import { AlertMessage, PopoverHeader, ScrollArea, Tooltip } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { Cloud, CloudAlert, CloudCheck, CloudDownload, CloudOff, RefreshCw, Settings } from "lucide-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getCollection } from "@/lib/sync/collections";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import { useProjectSetupPending } from "@/shared/projects/project-setup-requests";
import { isDefaultWorkspaceOnThisDevice, workspaceState } from "@/shared/workspaces/workspace-state";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { CloudOnlineDevices } from "./components/cloud-online-devices";
import { CloudReturnActions } from "./components/cloud-return-actions";
import { CloudSyncActivity } from "./components/cloud-sync-activity";
import { useCloudProjectStates } from "./data/cloud-project-states";

const viewId = "dashboard.projects.cloud-status";
const detailsId = "dashboard.projects.cloud-status-details";

const watchConnectivity = (changed: () => void) => {
  window.addEventListener("online", changed);
  window.addEventListener("offline", changed);
  return () => {
    window.removeEventListener("online", changed);
    window.removeEventListener("offline", changed);
  };
};

const useCloudProjectStatus = (projectId?: string) => {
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

const useCloudStatusPresentation = ({
  sync: state,
  online,
  error,
  setupError,
  settingUp,
}: ReturnType<typeof useCloudProjectStatus>) => {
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

const CloudStatusLabel = ({ label, icon: Icon, color }: ReturnType<typeof useCloudStatusPresentation>) => (
  <HStack gap="xs" minW="0">
    <Box color={color} display="flex" flexShrink="0">
      <Icon size={14} aria-hidden />
    </Box>
    <Text textStyle="label/XS" truncate>
      {label}
    </Text>
  </HStack>
);

const CloudStatus = ({ projectId }: { projectId?: string }) => (
  <CloudStatusLabel {...useCloudStatusPresentation(useCloudProjectStatus(projectId))} />
);

const CloudStatusDetails = ({ ctx, projectId }: { ctx: WorkbenchModuleContext; projectId: string }) => {
  const { t } = useTranslation("projects");
  const status = useCloudProjectStatus(projectId);
  const presentation = useCloudStatusPresentation(status);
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

  const settingsLabel = t("cloudStatus.settings", { defaultValue: "Cloud settings" });
  const download = sync?.download;

  return (
    <Stack gap="0" minW="0" minH="0" maxH="min(calc(70dvh - 2px), var(--available-height, 70dvh))" overflow="hidden">
      <PopoverHeader
        title={t("cloudStatus.title", { defaultValue: "Cloud sync" })}
        icon={<Cloud size={16} aria-hidden />}
        flexShrink="0"
        actions={
          <Tooltip content={settingsLabel}>
            <IconButton
              size="2xs"
              variant="ghost"
              aria-label={settingsLabel}
              onClick={() => void ctx.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "cloud" })}
            >
              <Settings size={16} aria-hidden />
            </IconButton>
          </Tooltip>
        }
      />
      <ScrollArea minH="0" viewportProps={{ minH: "0", flex: "1" }} contentProps={{ px: "md", pb: "sm" }}>
        <Stack gap="sm" align="start">
          <CloudStatusLabel {...presentation} />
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
            <Text color="fg.muted">
              {t("cloudStatus.settingUpTools", { defaultValue: "Setting up project tools" })}
            </Text>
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
        </Stack>
      </ScrollArea>
    </Stack>
  );
};

export const registerProjectCloudStatus = (ctx: WorkbenchModuleContext) => {
  const account = getDashboardAccountStatusQuery();
  ctx.views.registerView({
    id: viewId,
    title: "Cloud sync",
    body: { kind: "react", render: () => <CloudStatus projectId={getDashboardSelectedProjectId(ctx)} /> },
  });
  ctx.views.registerView({
    id: detailsId,
    title: "Cloud sync",
    body: {
      kind: "react",
      render: () => {
        const projectId = getDashboardSelectedProjectId(ctx);
        return projectId && <CloudStatusDetails key={projectId} ctx={ctx} projectId={projectId} />;
      },
    },
  });

  let item: ReturnType<typeof ctx.statusBar.registerItem> | undefined;
  const update = () => {
    const id = getDashboardSelectedProjectId(ctx);
    const status = account.getSnapshot().data;
    const visible = Boolean(id && status?.login && (status.cloudProjects.includes(id) || status.teamProjects?.[id]));
    if (visible && !item)
      item = ctx.statusBar.registerItem({ id: viewId, viewId, popoverViewId: detailsId, slot: "trailing" });
    if (!visible && item) {
      item.dispose();
      item = undefined;
    }
  };
  const stopAccount = account.subscribe(update);
  const stopProject = subscribeDashboardSelectedProject(ctx, update);
  update();
  return {
    dispose() {
      stopAccount();
      stopProject();
      item?.dispose();
    },
  };
};
