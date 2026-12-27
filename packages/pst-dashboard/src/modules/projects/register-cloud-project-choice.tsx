import { LoadingState } from "@pstdio/ui";
import { Suspense } from "react";
import { getApiClient } from "@/lib/api";
import { createDashboardResource } from "@/shared/app/resources";
import { lazyPanel } from "@/shared/components/lazy-panel";
import { isProjectWorkspaceAttached } from "@/shared/workspaces/workspace-state";
import { standardResourceIcons, type WorkbenchModuleContext } from "@/workbench/public/index";
import { findDashboardProject, mergeCloudProjectCatalog } from "./data/project-data";

const CloudProjectChoice = lazyPanel(async () => ({
  default: (await import("./components/cloud-project-choice")).CloudProjectChoice,
}));

const choiceOverlay = "dashboard-workbench.cloud-project-choice";

export const registerCloudProjectChoice = (ctx: WorkbenchModuleContext) => {
  ctx.views.registerView({
    id: choiceOverlay,
    title: "Cloud project",
    body: {
      kind: "react",
      render: (input) => (
        <Suspense fallback={<LoadingState />}>
          <CloudProjectChoice key={input.instance.resource?.id} input={input} />
        </Suspense>
      ),
    },
  });
  ctx.overlays.registerOverlay({
    id: choiceOverlay,
    viewId: choiceOverlay,
    config: { placement: "center", size: "md", closeOnInteractOutside: false },
  });

  /**
   * `chooseFolder` asks where an open, downloaded Cloud project's files go on this device. Selecting a project never
   * waits for its folder, so only project preparation asks.
   */
  return async (id: string, cloudCopyChoice?: boolean, name?: string, options: { chooseFolder?: boolean } = {}) => {
    const chooseFolder = Boolean(options.chooseFolder && findDashboardProject(id) && !isProjectWorkspaceAttached(id));
    if (!cloudCopyChoice && findDashboardProject(id) && !chooseFolder) return false;
    const client = getApiClient();
    const status = await client.account.status().catch(() => undefined);
    const accountId = status?.teamProjectOwners?.[id] ?? status?.teamProjects?.[id];
    const catalog = await client.account
      .projectsCatalog({ accountId, expectedDevice: status?.login ?? undefined })
      .catch(() => undefined);
    const choice = mergeCloudProjectCatalog([], catalog).find((project) => project.id === id);
    if (!choice && !cloudCopyChoice) return false;
    const title = choice?.name ?? name ?? "Cloud project";
    const resource =
      choice?.resource ?? createDashboardResource("project", id, title, standardResourceIcons.project, id);
    ctx.overlays.openOverlay(choiceOverlay, {
      resource,
      title,
      ...((accountId || chooseFolder) && {
        pageContext: {
          page: { kind: "page", extensionId: "pstdio", id: choiceOverlay },
          params: { ...(accountId && { accountId }), ...(chooseFolder && { chooseFolder }) },
        },
      }),
    });
    return true;
  };
};
