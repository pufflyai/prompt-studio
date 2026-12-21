import type { EndpointApp } from "../../../test-utils/test-with-app";
import { hashExtensionSource, loadExtensionSource } from "../../extensions/extension-runtime";

export const enableSkillSource = async (
  handle: EndpointApp,
  projectId: string,
  sourcePath: string,
  installName: string,
) => {
  const loaded = await loadExtensionSource(sourcePath, { extensionApiMode: handle.deps.extensionApiMode });
  await handle.deps.extensionService.enableInstalledSourceForProject({
    projectId,
    installName,
    displayName: loaded.metadata.displayName,
    extensionId: loaded.metadata.id,
    manifest: loaded.manifest,
    name: loaded.metadata.name,
    sourceHash: hashExtensionSource(sourcePath),
    sourcePath,
    version: loaded.metadata.version ?? null,
  });
};
