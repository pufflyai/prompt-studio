import type { CloudProjectCatalogEntry, ProjectSyncStatus } from "pstdio-api-contracts";
import type { RouteDeps } from "../../features/deps";
import { deviceProjectCopyKey } from "./project-copy-retry";
import type { ProjectCopy } from "./project-copy-store";

/** One project in a device's Cloud catalog: where its copy is and what can be done with it. */
export const createCatalogEntry =
  (
    input: {
      projects: Pick<RouteDeps["projectService"], "get">;
      syncStatus: (id: string) => Promise<ProjectSyncStatus>;
    },
    folderErrors: Map<string, string>,
  ) =>
  async (
    id: string,
    choice: ProjectCopy | undefined,
    online: boolean,
    member: boolean,
    cloudDeletion: boolean,
    retrying: () => boolean,
  ): Promise<CloudProjectCatalogEntry | undefined> => {
    const project = await input.projects.get(id);
    if (!project && !choice && !member) return;
    const name = choice?.name ?? project?.name ?? id;
    const sync = project && !choice ? await input.syncStatus(id).catch(() => undefined) : undefined;
    const presence = choice?.phase ?? (sync?.offlineReady ? "downloaded" : "downloading");
    return {
      id,
      name,
      presence,
      online,
      downloadError: choice?.phase === "downloading" ? folderErrors.get(deviceProjectCopyKey(choice, id)) : undefined,
      actions: {
        removeLocal: presence === "removing" || Boolean(member && project && !choice),
        download: online && member && !retrying() && (presence === "cloud-only" || presence === "downloading"),
        deleteCloud: online && member && cloudDeletion,
      },
    };
  };
