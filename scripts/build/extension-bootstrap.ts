import { releaseExtensionApi } from "../release/extension-runtime-hosts";
import { createRegistryClient, starterExtensionIds, type EmbeddedRegistrySeed } from "pstdio-extensions/distribution";


/** Record the exact identities installed by this host's starter selection. */
export const extensionBootstrap = async (registryRef: string, seed?: EmbeddedRegistrySeed) => {
  const registry = registryRef.slice(4);
  const client = createRegistryClient(registry);
  const releases: Record<string, { version: string; sha256: string }> = {};
  for (const id of starterExtensionIds) {
    const release = seed?.releases[id]?.release ?? await client.latest(id, releaseExtensionApi.apiVersion, undefined, process.env.PSTDIO_BUILD_RELEASE_CHANNEL === "nightly");
    releases[id] = { version: release.version, sha256: release.sha256 };
  }
  return { registry, releases };
};
