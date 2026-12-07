import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRegistryClient, packExtension, releaseBundleHost } from "pstdio-extensions/distribution";
import { buildRegistryReleaseArtifacts } from "../build/release-runtime-artifact";
import { releasedApiBaselines } from "../verify/extension-api-baselines";
import { publishedExtensionDirs, verifyPublishedExtension } from "../verify/verify-published-extensions";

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
    const runtime =
      id === "pstdio.planner" && !existing?.bundles?.some((bundle) => bundle.host === releaseBundleHost());
    const preview = !existing?.preview;
    if (existing && !runtime && !preview) {
      console.log(`${id}@${manifest.version} is already published.`);
      continue;
    }
    const packed = await packExtension(join(root, dir));
    if (existing && existing.sha256 !== packed.sha256) {
      console.log(`Skipping backfill for ${id}@${manifest.version}: the checkout differs from the published package.`);
      continue;
    }
    await verifyPublishedExtension(root, dir, releases);
    const artifacts = await buildRegistryReleaseArtifacts(
      root,
      { ...packed.manifest, bytes: packed.bytes, sha256: packed.sha256 },
      { runtime, preview },
    );
    const release = `${id}@${manifest.version}`;
    const destination = join(output, release);
    await mkdir(destination);
    if (!existing) await Bun.write(join(destination, "package.tgz"), packed.bytes);
    if (artifacts.runtime) await Bun.write(join(destination, "runtime.tgz"), artifacts.runtime.bytes);
    if (artifacts.preview) await Bun.write(join(destination, "preview.json"), artifacts.preview);
    staged.push(release);
  }
  await Bun.write(join(output, "releases.json"), JSON.stringify(staged));
};

const publish = async (registry: string, token: string, output: string) => {
  const postFile = async (endpoint: string, path: string, type: string) => {
    const body = Bun.file(path);
    if (!(await body.exists())) return;
    const response = await fetch(`${registry.replace(/\/$/, "")}${endpoint}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": type },
      body,
    });
    if (!response.ok) throw new Error(`PSX publication failed at ${endpoint} (${response.status}).`);
  };
  const staged: unknown = await Bun.file(join(output, "releases.json")).json();
  if (!Array.isArray(staged) || !staged.every((release) => typeof release === "string"))
    throw new Error("Invalid staged release list.");
  for (const release of staged) {
    const match = /^(pstdio)\.([a-z][a-z0-9-]*)@(\d+\.\d+\.\d+)$/.exec(release);
    if (!match) throw new Error(`Invalid staged extension release: ${release}`);
    const [, publisher, name, version] = match;
    const api = `/api/${publisher}/${name}/${version}`;
    const path = join(output, release);
    await postFile("/api/-/publish", join(path, "package.tgz"), "application/gzip");
    await postFile(`${api}/preview`, join(path, "preview.json"), "application/json");
    await postFile(`${api}/bundles`, join(path, "runtime.tgz"), "application/gzip");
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
