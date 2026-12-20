import { mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { releaseExtensionApi } from "../release/extension-runtime-hosts";
import { createRegistryClient, selectReleaseBundle, starterExtensionIds, workspaceStarters, packExtensionSource, releaseBundleHost, type EmbeddedRegistrySeed, type RegistryRelease } from "pst-extensions/distribution";
import { packPilotStarter } from "./pilot-starter";
import { buildReleaseRuntimeArtifact } from "./release-runtime-artifact";

/** Release artifacts contain the same published packages and native runtimes as a PSX install. */
export const bundledStarters = async (root: string, registryRef: string, target: string) => {
  const registry = registryRef.slice(4).replace(/\/$/, "");
  const published = ["stable", "nightly"].includes(process.env.PSTDIO_BUILD_RELEASE_CHANNEL ?? "");
  // Only an explicit local pilot build can embed starters for the experimental host.
  const mode = !published && process.env.PSTDIO_EXPERIMENTAL_SQLITE === "1" ? recordsExtensionApi : releaseExtensionApi;
  const host = `${releaseBundleHost(mode).split(":").slice(0, 4).join(":")}:${target.replace(/^bun-/, "").replace(/^windows-/, "win32-").replace("-", ":")}`;
  if (!published && host !== releaseBundleHost(mode)) throw new Error("Development starter bundles require a native target. Published runtime variants are required for cross-platform release builds.");
  // Release packaging can wait for a cold registry without changing interactive request deadlines.
  const client = createRegistryClient(registry, 60_000);
  const directory = join(root, "__test-tmp__/bundled-starters", target);
  await mkdir(directory, { recursive: true });
  const seed: EmbeddedRegistrySeed = { registry, releases: {} };
  const workspace = published ? [] : workspaceStarters(root);
  for (const id of starterExtensionIds) {
    let release: RegistryRelease;
    let source: Uint8Array;
    let runtime: Uint8Array;
    if (published) {
      release = await client.latest(id, releaseExtensionApi.apiVersion, undefined, process.env.PSTDIO_BUILD_RELEASE_CHANNEL === "nightly");
      source = await client.downloadSource(release);
      const descriptor = selectReleaseBundle(release, host);
      if (!descriptor) throw new Error(`Bundled starter ${release.id} has no qualified runtime for ${host}`);
      runtime = await client.downloadBundle(release, descriptor, undefined, host);
    } else {
      // Source/PR builds prepare the selected checkout; published builds above require immutable PSX releases.
      const path = join(root, workspace.find((entry) => entry.id === id)!.dir);
      const packed = mode === recordsExtensionApi ? await packPilotStarter(root, path) : await packExtensionSource(path);
      if (packed.manifest.id !== id) throw new Error(`Starter source identity differs from ${id}`);
      const prepared = await buildReleaseRuntimeArtifact(root, { ...packed.manifest, bytes: packed.bytes, sha256: packed.sha256 }, mode);
      source = packed.bytes;
      runtime = prepared.bytes;
      release = { ...packed.manifest, sha256: packed.sha256, withdrawn: false, bundles: [prepared.descriptor] };
    }
    const sourcePath = join(directory, `${release.id}.tgz`);
    const runtimePath = join(directory, `${release.id}.runtime.tgz`);
    await Bun.write(sourcePath, source);
    await Bun.write(runtimePath, runtime);
    seed.releases[release.id] = { release, source: sourcePath, runtime: runtimePath };
  }
  return seed;
};

export const compiledStarterInputs = (root: string, seed: EmbeddedRegistrySeed, target: string) => {
  const manifestDirectory = join(root, "packages/pstdio/src");
  const prefix = target.includes("windows") ? "B:/~BUN/root/" : "/$bunfs/root/";
  const virtual = (path: string) => prefix + relative(root, path).replaceAll("\\", "/");
  const files = Object.values(seed.releases).flatMap((entry) => [entry.source, ...(entry.runtime ? [entry.runtime] : [])]);
  return {
    imports: files.map((path) => `import ${JSON.stringify(`./${relative(manifestDirectory, path).replaceAll("\\", "/")}`)} with { type: "file" };`).join("\n"),
    seed: { registry: seed.registry, releases: Object.fromEntries(Object.entries(seed.releases).map(([id, entry]) => [id, { ...entry, source: virtual(entry.source), ...(entry.runtime ? { runtime: virtual(entry.runtime) } : {}) }])) },
  };
};
