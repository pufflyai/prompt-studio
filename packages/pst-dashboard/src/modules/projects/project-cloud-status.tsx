import { Stack } from "@chakra-ui/react";
import { type ReactNode, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import { readConfirmedSettings } from "@/shared/settings/synced-settings";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { CloudPopover } from "./components/cloud-popover";
import {
  CloudProjectSync,
  CloudStatusLabel,
  useCloudProjectStatus,
  useCloudStatusPresentation,
} from "./components/cloud-project-sync";
import { CloudWidget, CloudWidgetLabel } from "./components/cloud-widget";

const viewId = "dashboard.projects.cloud-status";
const detailsId = "dashboard.projects.cloud-status-details";
const widgetLabelId = "dashboard.projects.cloud-widget-label";
const widgetId = "dashboard.projects.cloud-widget";

const CloudStatus = ({ projectId }: { projectId?: string }) => (
  <CloudStatusLabel {...useCloudStatusPresentation(useCloudProjectStatus(projectId))} />
);

const CloudStatusDetails = ({ ctx, projectId }: { ctx: WorkbenchModuleContext; projectId: string }) => {
  const { t } = useTranslation("projects");
  const status = useCloudProjectStatus(projectId);
  const presentation = useCloudStatusPresentation(status);
  return (
    <CloudPopover ctx={ctx} title={t("cloudStatus.title", { defaultValue: "Cloud sync" })}>
      <Stack gap="sm" align="start">
        <CloudStatusLabel {...presentation} />
        <CloudProjectSync ctx={ctx} projectId={projectId} status={status} />
      </Stack>
    </CloudPopover>
  );
};

/** The browser keeps one status bar item for all projects, so its content follows the open one. */
const OpenProject = ({ ctx, render }: { ctx: WorkbenchModuleContext; render: (projectId: string) => ReactNode }) => {
  const projectId = useSyncExternalStore(
    (changed) => subscribeDashboardSelectedProject(ctx, changed),
    () => getDashboardSelectedProjectId(ctx),
  );
  return projectId ? render(projectId) : null;
};

/**
 * With Teams on, the item is where a person signs in and chooses where a project syncs, so every project has it.
 * With Teams off, it only reports on projects that sync.
 */
const cloudItemViews = (projectId?: string) => {
  const account = getDashboardAccountStatusQuery().getSnapshot().data;
  if (!projectId) return;
  if (readConfirmedSettings()?.teams_enabled) return { viewId: widgetLabelId, popoverViewId: widgetId };
  if (account?.login && (account.cloudProjects.includes(projectId) || account.teamProjects?.[projectId]))
    return { viewId, popoverViewId: detailsId };
};

export const registerProjectCloudStatus = (ctx: WorkbenchModuleContext) => {
  const register = (id: string, title: string, render: (projectId: string) => ReactNode) =>
    ctx.views.registerView({
      id,
      title,
      body: {
        kind: "react",
        render: () => <OpenProject ctx={ctx} render={render} />,
      },
    });
  register(viewId, "Cloud sync", (id) => <CloudStatus projectId={id} />);
  register(detailsId, "Cloud sync", (id) => <CloudStatusDetails key={id} ctx={ctx} projectId={id} />);
  register(widgetLabelId, "Prompt Studio Cloud", (id) => <CloudWidgetLabel projectId={id} />);
  register(widgetId, "Prompt Studio Cloud", (id) => <CloudWidget key={id} ctx={ctx} projectId={id} />);

  let shown: string | undefined;
  let item: ReturnType<typeof ctx.statusBar.registerItem> | undefined;
  const update = () => {
    const views = cloudItemViews(getDashboardSelectedProjectId(ctx));
    if (views?.viewId === shown) return;
    item?.dispose();
    // Both kinds share one ID, so the item keeps the place that the person gave it.
    item = views && ctx.statusBar.registerItem({ id: viewId, slot: "trailing", ...views });
    shown = views?.viewId;
  };
  const stops = [
    getDashboardAccountStatusQuery().subscribe(update),
    subscribeDashboardSelectedProject(ctx, update),
    getRuntimeCollections().subscribeCollections((change) => {
      if (!change || change.table === "settings") update();
    }),
  ];
  update();
  return {
    dispose() {
      for (const stop of stops) stop();
      item?.dispose();
    },
  };
};
