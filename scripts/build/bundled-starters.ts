import { mkdir } from "node:fs/promises";
import { join, relative } from "node:path";
import { type ExtensionApiMode, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { releaseExtensionApi } from "../release/extension-runtime-hosts";
import {
  supportsExtensionApiVersion,
  createRegistryClient,
  selectReleaseBundle,
  starterExtensionIds,
  workspaceStarters,
  packExtensionSource,
  releaseBundleHost,
  type EmbeddedRegistrySeed,
  type RegistryRelease,
} from "pst-extensions/distribution";
import { packPilotStarter } from "./pilot-starter";
import { buildReleaseRuntimeArtifact } from "./release-runtime-artifact";

// These two source packages switch to Records before the app can stop opening
// PGlite homes. Keep the development binary usable with either host. Remove
// these explicit PSX pins when the release provider switches to Records.
const legacyStarters: Record<string, { version: string; sha256: string }> = {
  "pstdio.session-browser": {
    version: "0.6.7",
    sha256: "163f26d42e0f09c7a295eae91aaed6bdec7372aab17ad6bb9e5f349459110773",
  },
  "pstdio.onboarding": { version: "0.4.4", sha256: "7416bfec7b8cc9e1909fe08c663c64a1f2ae526d54bb332689e5463801406d09" },
};

/** Release artifacts contain the same published packages and native runtimes as a PSX install. */
export const bundledStarters = async (root: string, registryRef: string, target: string) => {
  const registry = registryRef.slice(4).replace(/\/$/, "");
  const published = ["stable", "nightly"].includes(process.env.PSTDIO_BUILD_RELEASE_CHANNEL ?? "");
  const pilot = !published && process.env.PSTDIO_EXPERIMENTAL_SQLITE === "1";
  const workspace = published ? [] : workspaceStarters(root);
  const compatibility = new Set<string>();
  if (!published && !pilot) {
    for (const entry of workspace) {
      if (!Object.hasOwn(legacyStarters, entry.id)) continue;
      const manifest = await Bun.file(join(root, entry.dir, "package.json")).json();
      const range = manifest.engines?.pstdio;
      if (
        typeof range === "string" &&
        !supportsExtensionApiVersion(range, releaseExtensionApi.apiVersion) &&
        supportsExtensionApiVersion(range, recordsExtensionApi.apiVersion)
      )
        compatibility.add(entry.id);
    }
  }
  const input = { root, registry, target, workspace, published };
  const seed: EmbeddedRegistrySeed = {
    registry,
    releases: await prepare(input, pilot ? recordsExtensionApi : releaseExtensionApi, compatibility),
  };
  if (compatibility.size) seed.records = await prepare(input, recordsExtensionApi, new Set());
  return seed;
};

interface StarterBuild {
  root: string;
  registry: string;
  target: string;
  workspace: ReturnType<typeof workspaceStarters>;
  published: boolean;
}

const prepare = async (
  { root, registry, target, workspace, published }: StarterBuild,
  mode: ExtensionApiMode,
  compatibility: ReadonlySet<string>,
) => {
  const host = `${releaseBundleHost(mode).split(":").slice(0, 4).join(":")}:${target
    .replace(/^bun-/, "")
    .replace(/^windows-/, "win32-")
    .replace("-", ":")}`;
  if (!published && host !== releaseBundleHost(mode))
    throw new Error(
      "Development starter bundles require a native target. Published runtime variants are required for cross-platform release builds.",
    );
  // Release packaging can wait for a cold registry without changing interactive request deadlines.
  const client = createRegistryClient(registry, 60_000);
  const directory = join(root, "__test-tmp__/bundled-starters", target);
  await mkdir(directory, { recursive: true });
  const releases: EmbeddedRegistrySeed["releases"] = {};
  for (const id of starterExtensionIds) {
    let release: RegistryRelease;
    let source: Uint8Array;
    let runtime: Uint8Array;
    if (published || compatibility.has(id)) {
      if (compatibility.has(id)) {
        const pin = legacyStarters[id];
        release = await client.exact(id, pin.version, mode.apiVersion);
        if (release.sha256 !== pin.sha256)
          throw new Error(`Legacy starter source differs from the verified release of ${id}`);
      } else
        release = await client.latest(
          id,
          releaseExtensionApi.apiVersion,
          undefined,
          process.env.PSTDIO_BUILD_RELEASE_CHANNEL === "nightly",
        );
      source = await client.downloadSource(release);
      const descriptor = selectReleaseBundle(release, host);
      if (!descriptor) throw new Error(`Bundled starter ${release.id} has no qualified runtime for ${host}`);
      runtime = await client.downloadBundle(release, descriptor, undefined, host);
    } else {
      // Source/PR builds prepare the selected checkout; published builds above require immutable PSX releases.
      const path = join(root, workspace.find((entry) => entry.id === id)!.dir);
      const packed =
        mode === recordsExtensionApi ? await packPilotStarter(root, path) : await packExtensionSource(path);
      if (packed.manifest.id !== id) throw new Error(`Starter source identity differs from ${id}`);
      const prepared = await buildReleaseRuntimeArtifact(
        root,
        { ...packed.manifest, bytes: packed.bytes, sha256: packed.sha256 },
        mode,
      );
      source = packed.bytes;
      runtime = prepared.bytes;
      release = { ...packed.manifest, sha256: packed.sha256, withdrawn: false, bundles: [prepared.descriptor] };
    }
    const name = mode === recordsExtensionApi ? `records-${release.id}` : release.id;
    const sourcePath = join(directory, `${name}.tgz`);
    const runtimePath = join(directory, `${name}.runtime.tgz`);
    await Bun.write(sourcePath, source);
    await Bun.write(runtimePath, runtime);
    releases[release.id] = { release, source: sourcePath, runtime: runtimePath };
  }
  return releases;
};

export const compiledStarterInputs = (root: string, seed: EmbeddedRegistrySeed, target: string) => {
  const manifestDirectory = join(root, "packages/pstdio/src");
  const prefix = target.includes("windows") ? "B:/~BUN/root/" : "/$bunfs/root/";
  const virtual = (path: string) => prefix + relative(root, path).replaceAll("\\", "/");
  const files = [...Object.values(seed.releases), ...Object.values(seed.records ?? {})].flatMap((entry) => [
    entry.source,
    ...(entry.runtime ? [entry.runtime] : []),
  ]);
  const embedded = (releases: EmbeddedRegistrySeed["releases"]) =>
    Object.fromEntries(
      Object.entries(releases).map(([id, entry]) => [
        id,
        { ...entry, source: virtual(entry.source), ...(entry.runtime ? { runtime: virtual(entry.runtime) } : {}) },
      ]),
    );
  return {
    imports: files
      .map(
        (path) =>
          `import ${JSON.stringify(`./${relative(manifestDirectory, path).replaceAll("\\", "/")}`)} with { type: "file" };`,
      )
      .join("\n"),
    seed: {
      registry: seed.registry,
      releases: embedded(seed.releases),
      ...(seed.records && { records: embedded(seed.records) }),
    },
  };
};
