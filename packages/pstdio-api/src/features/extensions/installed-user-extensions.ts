import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { createInstalledExtensionSourcesDBService } from "pst-db";
import { resolvePstHome } from "pst-paths";
import { EXTENSION_INSTALLING_MARKER } from "./install-extension-source";

export const getInstalledUserSources = async (
  sources: Pick<ReturnType<typeof createInstalledExtensionSourcesDBService>, "list">,
) => {
  const root = resolve(resolvePstHome(), "extensions");
  return (await sources.list()).filter(
    (source) =>
      source.status === "loaded" &&
      dirname(resolve(source.source_path)) === root &&
      existsSync(source.source_path) &&
      !existsSync(join(source.source_path, EXTENSION_INSTALLING_MARKER)),
  );
};
