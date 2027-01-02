import type { UpdateProjectInput } from "@pstdio/sdk/api";
import { collectPages, type PstdioClient } from "@pstdio/sdk/client";
import { findAgentModel } from "pst-api-contracts/agent-model-params";
import { classifyApiWrite, operationSubject, type WorkbenchOperations } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";

export type ProjectDefaultPatch = Pick<
  UpdateProjectInput,
  "default_agent_id" | "default_agent_model" | "default_agent_params"
>;
export type ProjectDefaults = Required<Omit<ProjectDefaultPatch, "default_agent_params">>;

export const readPresetParams = async (
  agents: Pick<PstdioClient["agents"], "getParamDefaults" | "queryModels">,
  projectId: string,
  agentId: string,
  model?: string,
) => {
  // Omitting the model in the defaults API reads the base schema, even when
  // the harness default model has its own options.
  const selected =
    model ?? findAgentModel(await collectPages((page) => agents.queryModels(projectId, agentId, page)), undefined)?.id;
  return (await agents.getParamDefaults(projectId, agentId, selected)).defaults;
};

const domain = "project.defaults";

export const createProjectDefaultOperations = <T extends ProjectDefaults>(input: {
  operations: WorkbenchOperations;
  read(projectId: string, signal: AbortSignal): Promise<T>;
  readParams(projectId: string, agentId: string, model?: string): Promise<Record<string, string | boolean>>;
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
        const { default_agent_params, ...identity } = patch;
        const fields = Object.keys(identity) as (keyof ProjectDefaults)[];
        if (!fields.every((field) => Object.is(result[field], identity[field]))) return { status: "unknown" };
        const overrides = Object.entries(default_agent_params ?? {});
        if (overrides.length) {
          if (!result.default_agent_id) return { status: "unknown" };
          const stored = await input.readParams(
            projectId,
            result.default_agent_id,
            result.default_agent_model ?? undefined,
          );
          signal.throwIfAborted();
          if (!overrides.every(([key, value]) => stored[key] === value)) return { status: "unknown" };
        }
        return { status: "confirmed", result };
      },
      classify: classifyApiWrite,
    });
  },
});
