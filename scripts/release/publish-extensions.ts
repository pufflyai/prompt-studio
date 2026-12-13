import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import {
  createRegistryClient,
  inspectExtensionReleaseBundle,
  type PackageIdentity,
  packageCatalogMetadata,
  packageSha256,
  packExtension,
  type RegistryRelease,
  readExtensionPackage,
  releaseBundleHost,
} from "pstdio-extensions/distribution";
import { buildRegistryReleaseArtifacts } from "../build/release-runtime-artifact";
import { releasedApiBaselines } from "../verify/extension-api-baselines";
import { verifyPublishedExtension } from "../verify/verify-published-extensions";
import { extensionReleaseTargets } from "./extension-release-targets";
import { extensionRuntimeHost, requiredExtensionRuntimeHosts } from "./extension-runtime-hosts";

const currentCatalogMetadata = (existing: RegistryRelease | undefined, manifest: Record<string, unknown>) => {
  const expected = packageCatalogMetadata(manifest);
  return (
    existing?.displayName === expected.displayName &&
    existing.description === expected.description &&
    existing.icon === expected.icon &&
    JSON.stringify(existing.extensionPack ?? null) === JSON.stringify(expected.extensionPack)
  );
};

type ExtensionTarget = Awaited<ReturnType<typeof extensionReleaseTargets>>[number];

const writeRuntime = async (
  file: string,
  bytes: Uint8Array,
  { id, version, sha256 }: PackageIdentity,
  host: string,
) => {
  const { manifest } = await inspectExtensionReleaseBundle(bytes);
  if (
    manifest.extensionId !== id ||
    manifest.version !== version ||
    manifest.host !== host ||
    manifest.sourceSha256 !== sha256
  )
    throw new Error(`The prepared runtime does not match ${id}@${version} on ${host}.`);
  await Bun.write(file, bytes);
};

const prepareExtension = async (
  { id, dir, manifest, version }: ExtensionTarget,
  {
    root,
    output,
    client,
    baselines,
    scoped,
    preparePreview,
  }: {
    root: string;
    output: string;
    client: ReturnType<typeof createRegistryClient>;
    baselines: Awaited<ReturnType<typeof releasedApiBaselines>>;
    scoped: boolean;
    preparePreview: boolean;
  },
) => {
  const release = `${id}@${version}`;
  const existing = (await client.versions(id)).find((published) => published.version === version);
  if (existing?.withdrawn) {
    if (scoped) throw new Error(`${release} was withdrawn.`);
    return;
  }
  const host = releaseBundleHost();
  const runtime = !existing?.bundles?.some((bundle) => bundle.host === host && bundle.sourceSha256 === existing.sha256);
  const preview = preparePreview && !existing?.preview;
  const metadata = !currentCatalogMetadata(existing, manifest);
  const complete = !runtime && !preview && !metadata;
  if (!scoped && complete) {
    console.log(`${release} is already published.`);
    return;
  }
  const packed = await packExtension(join(root, dir));
  if (existing && existing.sha256 !== packed.sha256) {
    if (scoped) throw new Error(`${release} is published with different source. Version the extension first.`);
    console.log(`Skipping backfill for ${release}: the checkout differs from the published package.`);
    return;
  }
  const identity = { id, version, sha256: packed.sha256 };
  if (complete) return { identity, staged: false };
  if (runtime || preview) await verifyPublishedExtension(root, dir, baselines);
  const artifacts =
    runtime || preview
      ? await buildRegistryReleaseArtifacts(
          root,
          { ...packed.manifest, bytes: packed.bytes, sha256: packed.sha256 },
          { runtime, preview },
        )
      : { runtime: undefined, preview: undefined };
  const destination = join(output, release);
  await mkdir(destination);
  await Bun.write(join(destination, "package.tgz"), packed.bytes);
  if (artifacts.runtime) await writeRuntime(join(destination, "runtime.tgz"), artifacts.runtime.bytes, identity, host);
  if (artifacts.preview) await Bun.write(join(destination, "preview.json"), artifacts.preview);
  return { identity, staged: true };
};

const prepare = async (root: string, registry: string, output: string, ids?: string[], target?: string) => {
  const targets = await extensionReleaseTargets(root, ids);
  const client = createRegistryClient(registry);
  const baselines = await releasedApiBaselines(root);
  await mkdir(output);
  const releases: string[] = [];
  const selection: PackageIdentity[] = [];
  // Contribution previews belong to the source version and are shared by all runtime variants.
  const preparePreview = !ids || !target || target === "linux-x64";
  for (const target of targets) {
    const prepared = await prepareExtension(target, {
      root,
      output,
      client,
      baselines,
      scoped: ids !== undefined,
      preparePreview,
    });
    if (!prepared) continue;
    if (ids) selection.push(prepared.identity);
    if (prepared.staged) releases.push(`${target.id}@${target.version}`);
  }
  await Bun.write(join(output, "releases.json"), JSON.stringify(releases));
  if (ids) await Bun.write(join(output, "selection.json"), JSON.stringify(selection));
};

const readSelection = async (output: string, ids: string[]) => {
  const selection = (await Bun.file(join(output, "selection.json")).json()) as PackageIdentity[];
  if (
    !Array.isArray(selection) ||
    selection.length !== ids.length ||
    selection.some(({ id, version, sha256 }, index) => id !== ids[index] || !version || !/^[0-9a-f]{64}$/.test(sha256))
  )
    throw new Error("Prepared source does not match the requested extension IDs.");
  return selection;
};

const validateStagedRelease = async (output: string, release: string, selection?: PackageIdentity[]) => {
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*@[^/\\]+$/.test(release))
    throw new Error(`Invalid staged release: ${release}`);
  if (!selection) return;
  const expected = selection.find(({ id, version }) => release === `${id}@${version}`);
  if (!expected) throw new Error(`Unexpected staged release: ${release}.`);
  const source = await Bun.file(resolve(output, release, "package.tgz")).bytes();
  const { manifest } = await readExtensionPackage(source);
  if (expected.id !== manifest.id || expected.version !== manifest.version || expected.sha256 !== packageSha256(source))
    throw new Error(`Prepared source does not match selection for ${release}.`);
};

const publish = async (registry: string, token: string, output: string, ids?: string[]) => {
  const staged: unknown = await Bun.file(join(output, "releases.json")).json();
  if (!Array.isArray(staged) || !staged.every((release) => typeof release === "string"))
    throw new Error("Invalid staged release list.");
  const selection = ids && (await readSelection(output, ids));
  for (const release of staged) await validateStagedRelease(output, release, selection);
  for (const release of staged) {
    const path = resolve(output, release);
    const args = [
      process.execPath,
      "run",
      "--cwd",
      resolve(import.meta.dir, "../../packages/pstdio"),
      "pstdio",
      "extensions",
      "publish",
      join(path, "package.tgz"),
      "--registry",
      registry,
    ];
    const preview = join(path, "preview.json");
    const runtime = join(path, "runtime.tgz");
    const [hasPreview, hasRuntime] = await Promise.all([Bun.file(preview).exists(), Bun.file(runtime).exists()]);
    if (hasPreview) args.push("--preview", preview);
    if (hasRuntime) args.push("--runtime", runtime);
    if (!hasPreview && !hasRuntime) args.push("--source-only");
    const child = Bun.spawn(args, {
      env: { ...process.env, PSX_PUBLISH_TOKEN: token },
      stdout: "inherit",
      stderr: "inherit",
    });
    if ((await child.exited) !== 0) throw new Error(`Publication failed for ${release}`);
    console.log(`Published ${release}`);
  }
};

const verifyPublishedSelection = async (root: string, registry: string, output: string, ids: string[]) => {
  const client = createRegistryClient(registry);
  const targets = await requiredExtensionRuntimeHosts(root);
  for (const { id, version, sha256 } of await readSelection(output, ids)) {
    const release = await client.exact(id, version, EXTENSION_API_VERSION);
    if (release.sha256 !== sha256) throw new Error(`${id}@${version} published a different archive.`);
    await client.downloadSource(release);
    if (!(await client.preview(release))) throw new Error(`${id}@${version} is missing its contribution preview.`);
    for (const host of targets) {
      const bundle = release.bundles?.find((bundle) => bundle.host === host && bundle.sourceSha256 === sha256);
      if (!bundle) throw new Error(`${id}@${version} has no qualified runtime for ${host}.`);
      await client.downloadBundle(release, bundle, undefined, host);
    }
    console.log(`Verified ${id}@${version} on ${targets.length} targets.`);
  }
};

if (import.meta.main) {
  const [mode, destination] = Bun.argv.slice(2);
  const registry = process.env.PSTDIO_EXTENSION_REGISTRY;
  const token = process.env.PSX_PUBLISH_TOKEN;
  const requested = process.env.PSTDIO_RELEASE_EXTENSION_IDS;
  const ids = requested ? requested.split(",").map((id) => id.trim()) : undefined;
  const root = resolve(import.meta.dir, "../..");
  if (!registry || !destination) throw new Error("Set PSTDIO_EXTENSION_REGISTRY and an artifact directory.");
  if (mode === "prepare") {
    if (token) throw new Error("Release preparation must run without a publishing credential.");
    const target = process.env.PSTDIO_RELEASE_EXTENSION_TARGET;
    if (target && extensionRuntimeHost(target) !== releaseBundleHost())
      throw new Error(`Release target ${target} does not match the running Bun host ${releaseBundleHost()}.`);
    await prepare(root, registry, destination, ids, target);
  } else if (mode === "publish" && token) {
    await publish(registry, token, destination, ids);
  } else if (mode === "verify" && ids) {
    await verifyPublishedSelection(root, registry, destination, ids);
  } else {
    throw new Error("Choose prepare, publish, or verify. Publication requires PSX_PUBLISH_TOKEN.");
  }
}
