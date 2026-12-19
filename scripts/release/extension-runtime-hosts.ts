import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { releaseBundleHost } from "pstdio-extensions/distribution";

// Source packaging, registry publication and verification must agree with the shipping app provider.
export const releaseExtensionApi = legacyExtensionApi;

export const extensionRuntimeHost = (target: string) => {
  const runtimePrefix = releaseBundleHost(releaseExtensionApi).split(":").slice(0, 4).join(":");
  return `${runtimePrefix}:${target
    .replace(/^bun-/, "")
    .replace(/^windows-/, "win32-")
    .replace("-", ":")}`;
};

export const requiredExtensionRuntimeHosts = async (root: string) => {
  const { buildTargets } = (await Bun.file(join(root, "scripts/embed.json")).json()) as {
    buildTargets: { target: string }[];
  };
  return buildTargets.map(({ target }) => extensionRuntimeHost(target));
};
