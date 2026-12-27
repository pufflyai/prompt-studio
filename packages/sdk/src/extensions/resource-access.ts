import type { ExtensionResourcesApi, ResourceOperation, ResourceRef } from "pst-api-contracts/extension-kernel";

/** Call inside the command that applies the change, immediately before the protected operation. */
export const requireResourceAccess = async (
  resources: Pick<ExtensionResourcesApi, "checkAccess">,
  resource: ResourceRef,
  operation: ResourceOperation,
) => {
  const result = await resources.checkAccess?.(resource, operation);
  if (!result?.allowed) throw new Error(result?.reason ?? "Resource authorization is unavailable.");
  return result.participant;
};
