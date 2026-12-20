import type { PstdioClient } from "@pstdio/sdk/client";
import { collectPages } from "@pstdio/sdk/client";
import type { WebviewHostCapabilityParams } from "pst-api-contracts/extension-kernel";
import { getApiClient } from "@/lib/api";
import { resolveSynchronizedModel } from "@/shared/agents/agent-model-selection";
import {
  type RecentHarnessStorage,
  readRecentHarnessSelection,
  readRecentHarnessSetup,
  resolveInitialHarnessSelection,
} from "@/shared/command-params/recent-harness-param";

import { getProjectDefaultOperations } from "@/shared/projects/synced-project-defaults";

interface HarnessReadOptions {
  client?: Pick<PstdioClient, "agents" | "projects">;
  storage?: RecentHarnessStorage;
}

// Picks the harness and model the native harness field would open with, so an
// embedded picker and the native form start from the same choice.
export const createHarnessReadCapability =
  (projectId: string, options: HarnessReadOptions = {}) =>
  async (input: WebviewHostCapabilityParams["harnesses.read"]) => {
    const api = options.client ?? getApiClient();
    const [harnesses, confirmed] = await Promise.all([
      collectPages((page) => api.agents.query(projectId, page)),
      api.projects.get(projectId),
    ]);
    const project = options.client
      ? confirmed
      : (getProjectDefaultOperations().project(projectId, confirmed) ?? confirmed);
    // Each read is a new picker initialization, including explicit harness switches.
    const { current, recent } = harnessHistory(projectId, input, options.storage);
    const origin = { usedProjectDefaults: input.preferProjectDefault };
    if (input.preferProjectDefault && missingDefault(harnesses, project.default_agent_id))
      return { ...origin, harnesses, models: [] };
    const initial = resolveInitialHarnessSelection({
      current,
      recent,
      defaultAgent: project.default_agent_id,
      agents: harnesses,
    });
    const selected = harnesses.find((harness) => harness.id === initial.harnessId);
    if (!selected) return { ...origin, harnesses, models: [] };
    const models = selected.supportsModels
      ? await collectPages((page) => api.agents.queryModels(projectId, selected.id, page))
      : [];
    const synchronized = resolveSynchronizedModel({
      currentAgent: selected.id,
      currentModel: initial.model,
      configuredModel:
        selected.id === project.default_agent_id ? (project.default_agent_model ?? undefined) : undefined,
      modelsQuery: { isPending: false, data: models },
      modelHistory: [],
    });
    const model = (synchronized ?? initial.model) || undefined;
    // Model-specific options only apply when the schema is read for the selected model.
    const parameters = await api.agents.getParamDefaults(projectId, selected.id, model);
    return {
      ...origin,
      harnesses,
      models,
      schema: parameters.schema ?? undefined,
      defaults: parameters.defaults,
      selection: { harnessId: selected.id, ...(model ? { model } : {}) },
    };
  };

function harnessHistory(
  projectId: string,
  input: WebviewHostCapabilityParams["harnesses.read"],
  storage?: RecentHarnessStorage,
) {
  const saved =
    !input.preferProjectDefault && input.harnessId
      ? readRecentHarnessSetup(projectId, input.harnessId, storage)
      : undefined;
  return {
    current: { harnessId: input.harnessId ?? "", model: input.model || saved?.model || "" },
    recent: input.preferProjectDefault ? undefined : readRecentHarnessSelection(projectId, storage),
  };
}

function missingDefault(agents: { id: string; availability?: { type: string } }[], id?: string | null) {
  return id && !agents.some((agent) => agent.id === id && agent.availability?.type !== "NOT_FOUND");
}
