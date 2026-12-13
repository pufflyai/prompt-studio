import { join } from "node:path";
import { releaseBundleHost } from "pstdio-extensions/distribution";

export const requiredExtensionRuntimeHosts = async (root: string) => {
  const { buildTargets } = (await Bun.file(join(root, "scripts/embed.json")).json()) as {
    buildTargets: { target: string }[];
  };
  const runtimePrefix = releaseBundleHost().split(":").slice(0, 4).join(":");
  return buildTargets.map(
    ({ target }) =>
      `${runtimePrefix}:${target
        .replace(/^bun-/, "")
        .replace(/^windows-/, "win32-")
        .replace("-", ":")}`,
  );
};
