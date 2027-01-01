import { findAgentModel, resolveAgentModelParams } from "pst-api-contracts/agent-model-params";
import type { ExtensionHarnessInput } from "pst-api-contracts/extension-kernel";
import { defaultHarnessParams, validateHarnessParams } from "pst-api-runtime-host";
import type { HarnessRegistryService } from "../harnesses/harness-registry-service";
import { readCurrentHarness } from "../harnesses/read-current-harness";

const catalog = (registry: HarnessRegistryService, projectId: string, id: string) =>
  readCurrentHarness(registry, id, { projectId }, async (harness) => {
    const detection = await harness.detect({ projectId });
    if (!detection.available) throw new Error(detection.reason || "The harness is unavailable.");
    return {
      models: await harness.listModels({ projectId }),
      params: harness.params,
      supportsTextGeneration: harness.supportsTextGeneration,
    };
  });

export const checkHarnesses = async (
  registry: HarnessRegistryService,
  projectId: string,
  inputs: ExtensionHarnessInput[],
) => {
  if (!Array.isArray(inputs) || inputs.length > 50) throw new Error("Check up to 50 harness choices at once.");
  // Share reads within a picker, never across projects or later requests.
  const reads = new Map<string, ReturnType<typeof catalog>>();
  return Promise.all(
    inputs.map(async (input) => {
      try {
        if (!input?.harnessId) throw new Error("Choose a harness.");
        const read = reads.get(input.harnessId) ?? catalog(registry, projectId, input.harnessId);
        reads.set(input.harnessId, read);
        const info = await read;
        if (!info) throw new Error("The harness is not enabled for this project.");
        const model = findAgentModel(info.models, input.model);
        if (input.model && !model) throw new Error(`Model “${input.model}” is unavailable.`);
        const schema = resolveAgentModelParams(info.params, model);
        validateHarnessParams(schema, { ...defaultHarnessParams(schema), ...input.params });
        return { supportsTextGeneration: info.supportsTextGeneration };
      } catch (error) {
        return { supportsTextGeneration: false, reason: error instanceof Error ? error.message : String(error) };
      }
    }),
  );
};
