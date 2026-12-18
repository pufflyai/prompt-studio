import { createRequest } from "@pstdio/sdk/client";
import type { CreateProjectInput } from "pstdio-api-contracts";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { createRuntimeState } from "@/lib/sync/runtime-state";
import { dashboardCommandIds } from "@/shared/app/commands";
import {
  classifyApiWrite,
  getWorkbenchOperations,
  operationSubject,
  rememberSubmittedLabel,
} from "@/workbench/public/index";

export interface ProjectReceipt {
  id: string;
  name: string;
  created?: boolean;
  setupPending?: boolean;
}

interface TeamProjectInput {
  teamAccountId: string;
  name: string;
}

interface FolderDraft {
  path: string;
  team?: TeamProjectInput;
  project?: ProjectReceipt;
  setupFailed?: boolean;
}

const domain = "project.open-folder";

export const getProjectCreation = createRuntimeState((owner) => {
  const api = getRuntimeApiClient(owner);
  const request = createRequest(owner.connection);
  const queries = getDashboardScopedQueries(owner);
  const operations = getWorkbenchOperations(queries);
  let authorityGeneration = 0;
  const earlyProjects = new Set<string>();

  queries.subscribeScopeRetirement((scope) => {
    if (!Object.keys(scope).length) {
      authorityGeneration++;
      earlyProjects.clear();
    }
  });

  // Workspace provisioning can finish before the project-opened hooks complete.
  const waitForProjectSetup = async (id: string, signal: AbortSignal) => {
    const deadline = Date.now() + 60_000;
    for (;;) {
      const status = await request<Pick<ProjectReceipt, "setupPending">>(`/v1/projects/${encodeURIComponent(id)}`, {
        signal,
      });
      signal.throwIfAborted();
      if (!status.setupPending) return;
      if (Date.now() >= deadline) throw new Error("The project folder is not ready. Open it again to retry setup.");
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  };

  const open = async (
    path: string,
    team?: TeamProjectInput,
    onSetupAvailable?: (project: ProjectReceipt) => void,
  ): Promise<ProjectReceipt> => {
    const subject = operationSubject("project", "open-folder", path);
    const snapshot = operations.getSnapshot();
    if (snapshot.pending.some((entry) => entry.subjects.includes(subject) && activeStatuses.has(entry.status))) {
      throw new Error("This folder is already opening.");
    }

    const previous = snapshot.recovery
      .filter((entry) => {
        const draft = entry.draft as FolderDraft | undefined;
        return entry.domain === domain && draft?.path === path;
      })
      .at(-1);
    const retained = previous?.draft as FolderDraft | undefined;
    if (retained && retained.team?.teamAccountId !== team?.teamAccountId)
      throw new Error("This folder has a pending change for another account. Check System activity.");
    const draft: FolderDraft = retained ? { ...retained } : { path, ...(team && { team }) };
    if (previous) {
      const generation = authorityGeneration;
      const moved = await operations.transfer(previous.id, () => true);
      if (!moved || generation !== authorityGeneration) throw new Error("The original authority is no longer active.");
    }

    return operations
      .submit({
        domain,
        subjects: [subject],
        sourceCommand: {
          id: dashboardCommandIds.createProject,
          ...(draft.team && { args: { teamAccountId: draft.team.teamAccountId } }),
        },
        title: "Open project folder",
        intent: path,
        draft,
        releaseOnDiscard: true,
        classify: classifyApiWrite,
        async write(signal) {
          if (draft.project) {
            if (draft.setupFailed) await api.projects.retrySetup(draft.project.id, { signal });
            return draft.project;
          }

          // The server serializes by canonical folder path and opens the same project for a repeated explicit selection.
          const body: CreateProjectInput = {
            ...draft.team,
            initial_workspace: { provider_id: "pstdio.root", params: { path } },
          };
          const { id, name, created, setupPending } = await request<ProjectReceipt>("/v1/projects", {
            method: "POST",
            body,
            signal,
            headers: onSetupAvailable && !draft.team ? { prefer: "respond-async" } : undefined,
          });
          signal.throwIfAborted();
          const project = { id, name, created, ...(setupPending && { setupPending }) };
          draft.project = project;
          if (created && setupPending && onSetupAvailable) {
            // A retry can recover the same folder without replaying its onboarding.
            draft.project = { ...project, created: false };
            earlyProjects.add(project.id);
            onSetupAvailable(project);
          }
          return project;
        },
        async reconcile(project, signal) {
          if (project.setupPending) await waitForProjectSetup(project.id, signal);
          const workspaces = await api.workspaces.list(project.id, { signal });
          signal.throwIfAborted();
          const home = workspaces.find((workspace) => workspace.is_default);
          draft.setupFailed = Boolean(
            home?.setup_error || home?.provider_state === "failed" || home?.provider_state === "provider_missing",
          );
          if (home?.setup_error) throw new Error(home.setup_error);
          if (!home?.root_path || home.initializing || home.provider_state !== "ready")
            throw new Error("The project folder is not ready. Open it again to retry setup.");
          if (draft.team?.name === project.name) rememberSubmittedLabel("project", project.id, project.name);
        },
      })
      .result.finally(() => {
        if (draft.project?.setupPending) earlyProjects.delete(draft.project.id);
      });
  };

  const ownsProjectSetup = (projectId: string) => {
    if (earlyProjects.has(projectId)) return true;
    return operations.getSnapshot().recovery.some((entry) => {
      if (entry.domain !== domain) return false;
      const project = (entry.draft as FolderDraft | undefined)?.project;
      return project?.id === projectId && project.setupPending === true;
    });
  };
  return { open, ownsProjectSetup, read: operations.getSnapshot, subscribe: operations.subscribe };
});

const activeStatuses: ReadonlySet<string> = new Set(["queued", "writing", "reconciling"]);

export const projectCreationPresentation = (
  snapshot: ReturnType<ReturnType<typeof getProjectCreation>["read"]>,
  teamAccountId?: string,
) => {
  const isOpening = snapshot.pending.some((entry) => entry.domain === domain && activeStatuses.has(entry.status));
  const failure = snapshot.recovery
    .filter((entry) => {
      const draft = entry.draft as FolderDraft | undefined;
      return entry.domain === domain && !entry.dismissed && draft?.team?.teamAccountId === teamAccountId;
    })
    .at(-1);
  const draft = failure?.draft as FolderDraft | undefined;
  const error = failure?.error;
  return {
    isOpening,
    path: draft?.path,
    name: draft?.team?.name,
    error: isOpening || !error ? undefined : String(error instanceof Error ? error.message : error),
  };
};
