import type { HarnessStartInput } from "pstdio-api-contracts";
import { findAgentModel, resolveAgentModelParams } from "pstdio-api-contracts/agent-model-params";
import type { HarnessContext, HarnessProvider, MaybePromise } from "pstdio-api-contracts/extension-kernel";
import { validateHarnessParams } from "./harness-params";
import { assertRestrictedHarnessTarget } from "./restricted-harness-target";

export async function validateHarnessInput(
  provider: HarnessProvider,
  input: HarnessStartInput,
  read: <T>(operation: (context: HarnessContext) => MaybePromise<T>) => Promise<T>,
) {
  if (input.restriction) {
    if (provider.getRestrictedTarget || input.restriction.qualifiedTarget)
      assertRestrictedHarnessTarget(
        provider.getRestrictedTarget ? await read((context) => provider.getRestrictedTarget!(context)) : null,
        input.restriction.qualifiedTarget,
        input,
      );
    validateHarnessParams(provider.params, input.params);
    return;
  }
  if (!provider.listModels) {
    validateHarnessParams(provider.params, input.params);
    return;
  }
  const models = await read((context) => provider.listModels!(context));
  const model = findAgentModel(models, input.model);
  validateHarnessParams(resolveAgentModelParams(provider.params, model), input.params);
}
