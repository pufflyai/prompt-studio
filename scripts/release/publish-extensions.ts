import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  createRegistryClient,
  packageCatalogMetadata,
  packExtension,
  type RegistryRelease,
  releaseBundleHost,
} from "pstdio-extensions/distribution";
import { buildRegistryReleaseArtifacts } from "../build/release-runtime-artifact";
import { releasedApiBaselines } from "../verify/extension-api-baselines";
import { publishedExtensionDirs, verifyPublishedExtension } from "../verify/verify-published-extensions";

const currentCatalogMetadata = (existing: RegistryRelease | undefined, manifest: Record<string, unknown>) => {
  const expected = packageCatalogMetadata(manifest);
  return (
    existing?.displayName === expected.displayName &&
    existing.description === expected.description &&
    existing.icon === expected.icon &&
    JSON.stringify(existing.extensionPack ?? null) === JSON.stringify(expected.extensionPack)
  );
};

const prepare = async (root: string, registry: string, output: string) => {
  const client = createRegistryClient(registry);
  await mkdir(output);
  const releases = await releasedApiBaselines(root);
  const staged: string[] = [];
  for (const dir of await publishedExtensionDirs(root)) {
    const manifest = await Bun.file(join(root, dir, "package.json")).json();
    const id = `${manifest.publisher}.${manifest.name}`;
    const existing = (await client.versions(id)).find((release) => release.version === manifest.version);
    if (existing?.withdrawn) continue;
    const runtime = !existing?.bundles?.some((bundle) => bundle.host === releaseBundleHost());
    const preview = !existing?.preview;
    const metadata = !currentCatalogMetadata(existing, manifest);
    if (existing && !runtime && !preview && !metadata) {
      console.log(`${id}@${manifest.version} is already published.`);
      continue;
    }
    const packed = await packExtension(join(root, dir));
    if (existing && existing.sha256 !== packed.sha256) {
      console.log(`Skipping backfill for ${id}@${manifest.version}: the checkout differs from the published package.`);
      continue;
    }
    if (runtime || preview) await verifyPublishedExtension(root, dir, releases);
    const artifacts =
      runtime || preview
        ? await buildRegistryReleaseArtifacts(
            root,
            { ...packed.manifest, bytes: packed.bytes, sha256: packed.sha256 },
            { runtime, preview },
          )
        : { runtime: undefined, preview: undefined };
    const release = `${id}@${manifest.version}`;
    const destination = join(output, release);
    await mkdir(destination);
    await Bun.write(join(destination, "package.tgz"), packed.bytes);
    if (artifacts.runtime) await Bun.write(join(destination, "runtime.tgz"), artifacts.runtime.bytes);
    if (artifacts.preview) await Bun.write(join(destination, "preview.json"), artifacts.preview);
    staged.push(release);
  }
  await Bun.write(join(output, "releases.json"), JSON.stringify(staged));
};

const publish = async (registry: string, token: string, output: string) => {
  const staged: unknown = await Bun.file(join(output, "releases.json")).json();
  if (!Array.isArray(staged) || !staged.every((release) => typeof release === "string"))
    throw new Error("Invalid staged release list.");
  for (const release of staged) {
    if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*@[^/\\]+$/.test(release))
      throw new Error(`Invalid staged release: ${release}`);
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

if (import.meta.main) {
  const [mode, destination] = Bun.argv.slice(2);
  const registry = process.env.PSTDIO_EXTENSION_REGISTRY;
  const token = process.env.PSX_PUBLISH_TOKEN;
  if (!registry || !destination) throw new Error("Set PSTDIO_EXTENSION_REGISTRY and an artifact directory.");
  if (mode === "prepare") {
    if (token) throw new Error("Release preparation must run without a publishing credential.");
    await prepare(resolve(import.meta.dir, "../.."), registry, destination);
  } else if (mode === "publish" && token) {
    await publish(registry, token, destination);
  } else {
    throw new Error("Choose prepare or publish. Publication requires PSX_PUBLISH_TOKEN.");
  }
}
