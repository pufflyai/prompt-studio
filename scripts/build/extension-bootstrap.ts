import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient, type EmbeddedRegistrySeed } from "pstdio-extensions/distribution";
import { join } from "node:path";

/** Record the exact identities installed by this host's starter selection. */
export const extensionBootstrap = async (root: string, registryRef: string, seed?: EmbeddedRegistrySeed) => {
  const registry = registryRef.slice(4);
  const catalog = await Bun.file(join(root, "packages/pstdio-api/files/extension-catalog.json")).json();
  const client = createRegistryClient(registry);
  const releases: Record<string, { version: string; sha256: string }> = {};
  for (const entry of catalog.extensions.filter((entry: { default?: boolean }) => entry.default)) {
    if (!entry.extensionId) throw new Error("An initial tool requires a full extension ID");
    const release = seed?.releases[entry.extensionId]?.release ?? await client.latest(entry.extensionId, EXTENSION_API_VERSION, undefined, process.env.PSTDIO_BUILD_RELEASE_CHANNEL === "nightly");
    releases[entry.extensionId] = { version: release.version, sha256: release.sha256 };
  }
  return { registry, releases };
};
