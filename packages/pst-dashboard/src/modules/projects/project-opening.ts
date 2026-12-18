import { accountEvents } from "@pstdio/sdk/extensions";
import { getApiClient } from "@/lib/api";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import {
  subscribeToExtensionEventFeed,
  subscribeToExtensionEventReset,
} from "@/shared/extensions/extension-webview-broadcast";
import type { ProjectSetupRequests } from "@/shared/projects/project-setup-requests";
import { isProjectWorkspaceAttached, isProjectWorkspaceReady } from "@/shared/workspaces/workspace-state";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { getProjectCreation } from "./data/project-creation";
import { createProjectPreparation } from "./project-preparation";

/** Cloud owns download progress. Preparing the local folder must not block navigation. */
export const registerProjectOpening = (
  ctx: WorkbenchModuleContext,
  requests: ProjectSetupRequests,
  /** Opens the Cloud project dialog; resolves false when it could not. */
  chooseFolder?: (id: string) => Promise<boolean>,
) => {
  const asked = new Set<string>();
  const preparation = createProjectPreparation({
    selected: () => getDashboardSelectedProjectId(ctx),
    ready: (id) => isProjectWorkspaceReady(id) || getProjectCreation().ownsProjectSetup(id),
    status: (id) => getApiClient().account.projectSyncStatus(id),
    open: async (id, status) => {
      // A Cloud copy without a folder here asks where its files go, once, instead of getting a managed folder.
      if (chooseFolder && status.state !== "local" && !isProjectWorkspaceAttached(id)) {
        if (asked.has(id)) return;
        asked.add(id);
        if (await chooseFolder(id)) return;
        // Without the dialog, for example offline, the project still opens in a managed folder.
        asked.delete(id);
      }
      const projects = getApiClient().projects;
      return requests.run(id, () => projects.open(id));
    },
    failed: ctx.notifications.captureActionError("Open project"),
  });
  const refresh = () => {
    void preparation.refresh();
  };
  const subscriptions = [
    ctx.context.store.subscribeSelector((state) => state.values["dashboard.project.id"], refresh),
    subscribeToExtensionEventFeed((event) => {
      if ([accountEvents.changed.id, accountEvents.projectSyncChanged.id].includes(event.id)) refresh();
    }),
    subscribeToExtensionEventReset(refresh),
  ];
  refresh();
  return {
    dispose() {
      preparation.dispose();
      for (const stop of subscriptions) stop();
    },
  };
};
