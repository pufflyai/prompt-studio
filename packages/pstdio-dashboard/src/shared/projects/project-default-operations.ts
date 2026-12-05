import type { UpdateProjectInput } from "@pstdio/sdk/api";
import { classifyApiWrite } from "../../workbench/model/registries/mutations/operation-failures";
import { operationSubject, type WorkbenchOperations } from "../../workbench/model/registries/mutations/operations";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../workbench/shell/settings/settings-module";

export type ProjectDefaultPatch = Pick<UpdateProjectInput, "default_agent_id" | "default_agent_model">;
type ProjectDefaults = Required<ProjectDefaultPatch>;

const domain = "project.defaults";

export const createProjectDefaultOperations = <T extends ProjectDefaults>(input: {
  operations: WorkbenchOperations;
  read(projectId: string, signal: AbortSignal): Promise<T>;
  write(projectId: string, patch: ProjectDefaultPatch, signal: AbortSignal): Promise<T>;
}) => ({
  snapshot: input.operations.getSnapshot,
  subscribe: input.operations.subscribe,
  project<P extends ProjectDefaults>(projectId: string | undefined, confirmed?: P) {
    if (!projectId || !confirmed) return confirmed;
    let projected = confirmed;
    for (const entry of input.operations.getSnapshot().pending) {
      if (entry.domain === domain && entry.projectId === projectId) {
        projected = { ...projected, ...(entry.intent as ProjectDefaultPatch) };
      }
    }
    return projected;
  },
  submit(projectId: string, patch: ProjectDefaultPatch, reconcile: (saved: T, signal: AbortSignal) => Promise<void>) {
    return input.operations.submit({
      projectId,
      subjects: [operationSubject("project", projectId, "defaults")],
      domain,
      title: "Change project defaults",
      sourceCommand: { id: WORKBENCH_SETTINGS_OPEN_COMMAND_ID, args: { panelId: "runtime" } },
      intent: patch,
      draft: patch,
      write: (signal) => input.write(projectId, patch, signal),
      reconcile,
      async check(signal) {
        const result = await input.read(projectId, signal);
        const fields = Object.keys(patch) as (keyof ProjectDefaultPatch)[];
        return fields.every((field) => Object.is(result[field], patch[field]))
          ? { status: "confirmed", result }
          : { status: "unknown" };
      },
      classify: classifyApiWrite,
    });
  },
});
