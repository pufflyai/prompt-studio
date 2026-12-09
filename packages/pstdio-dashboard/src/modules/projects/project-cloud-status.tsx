import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { workbenchCommands } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { Cloud } from "lucide-react";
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
import { CloudReturnActions } from "./components/cloud-return-actions";
import { useCloudProjectStates } from "./data/cloud-project-states";

const viewId = "dashboard.projects.cloud-status";
const detailsId = "dashboard.projects.cloud-status-details";

const useCloudProjectStatus = (projectId?: string) => {
  useCollectionSelection({ tables: ["workspaces"] });
  const workspace = [...getCollection("workspaces").state.values()].find(
    (row) => row.project_id === projectId && isDefaultWorkspaceOnThisDevice(row),
  );
  const setupError =
    workspace?.setup_error ?? (workspace?.provider_error_json as { message?: string } | undefined)?.message;
  const { sync, error } = useCloudProjectStates(projectId ? [projectId] : [])(projectId ?? "");
  const setupPending = useProjectSetupPending(projectId);
  return {
    sync,
    error,
    setupPending,
    setupError: typeof setupError === "string" ? setupError : undefined,
    settingUp: Boolean(setupPending || (sync?.offlineReady && (!workspace || workspaceState(workspace) !== "ready"))),
  };
};

const useCloudStatusLabel = ({
  sync: state,
  error,
  setupError,
  settingUp,
}: ReturnType<typeof useCloudProjectStatus>) => {
  const { t } = useTranslation("projects");
  if (error || state?.away?.state === "held")
    return t("cloudStatus.attention", { defaultValue: "Sync needs attention" });
  if (setupError) return t("cloudStatus.setupFailed", { defaultValue: "Project setup needs attention" });
  if (settingUp) return t("cloudStatus.preparing", { defaultValue: "Preparing project" });
  switch (state?.state) {
    case "synced":
      return t("cloudStatus.synced", { defaultValue: "Synced" });
    case "offline":
      return t("cloudStatus.offline", { defaultValue: "Offline" });
    case "needs-attention":
      return t("cloudStatus.attention", { defaultValue: "Sync needs attention" });
    case "waiting-to-sync":
      return t("cloudStatus.syncing", { defaultValue: "Syncing" });
    default:
      return t("cloudStatus.downloading", { defaultValue: "Downloading project" });
  }
};

const CloudStatus = ({ projectId }: { projectId?: string }) => {
  const label = useCloudStatusLabel(useCloudProjectStatus(projectId));
  return (
    <HStack gap="xs">
      <Cloud size={14} />
      <Text>{label}</Text>
    </HStack>
  );
};

const CloudStatusDetails = ({ ctx, projectId }: { ctx: WorkbenchModuleContext; projectId: string }) => {
  const { t } = useTranslation("projects");
  const status = useCloudProjectStatus(projectId);
  const label = useCloudStatusLabel(status);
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

  return (
    <Stack gap="sm" align="start">
      <Text>{label}</Text>
      {sync?.download && sync.download.total !== null && (
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          {t("cloudStatus.downloadProgress", {
            defaultValue: "{{completed}} of {{total}} sources downloaded",
            ...sync.download,
          })}
        </Text>
      )}
      {sync?.away?.state === "held" && <CloudReturnActions projectId={projectId} changes={sync.away} />}
      {(setupError || error) && <Text color="fg.muted">{setupError ?? error}</Text>}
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
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void ctx.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "cloud" })}
      >
        {t("cloudStatus.settings", { defaultValue: "Cloud settings" })}
      </Button>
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
    const visible = Boolean(
      id && status?.login && !status.cloudPaused && (status.cloudProjects.includes(id) || status.teamProjects?.[id]),
    );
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
