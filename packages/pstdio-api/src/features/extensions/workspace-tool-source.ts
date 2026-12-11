import { type ExtensionApiMode, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { loadExtensionSource } from "./extension-runtime";

export const combinedWorkspacesSource = async (
  sourcePath: string,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  const loaded = await loadExtensionSource(sourcePath, { accepted: true, extensionApiMode });
  const providers = loaded.definition.workspaceTypes;
  return (
    Array.isArray(providers) &&
    providers.some(
      (provider) => typeof provider === "object" && provider !== null && "id" in provider && provider.id === "git",
    )
  );
};
