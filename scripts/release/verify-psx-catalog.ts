import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient, parseExtensionCatalog, releaseBundleHost } from "pstdio-extensions/distribution";

const registry = Bun.argv[2];
if (!registry) throw new Error("Usage: bun scripts/release/verify-psx-catalog.ts <registry-url>");
const client = createRegistryClient(registry);
const health = await fetch(`${registry.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(10_000) });
if (!health.ok || (await health.json()).status !== "ok")
  throw new Error(`Registry health check failed (${health.status}).`);

const catalog = parseExtensionCatalog(
  await Bun.file(join(import.meta.dir, "../../packages/pstdio-api/files/extension-catalog.json")).json(),
);
const publicEntries = catalog.extensions.filter(
  (entry) => entry.origin.ref === "{hostRelease}" && (entry.listed !== false || entry.default),
);
if (publicEntries.length === 0) throw new Error("No public host-managed entries to verify.");
const errors: Error[] = [];
const build = await Bun.file(join(import.meta.dir, "../embed.json")).json();
const runtimePrefix = releaseBundleHost().split(":").slice(0, 4).join(":");
const runtimeHosts = (build.buildTargets as { target: string }[]).map(
  ({ target }) =>
    `${runtimePrefix}:${target
      .replace(/^bun-/, "")
      .replace(/^windows-/, "win32-")
      .replace("-", ":")}`,
);
const initialRuntimeBytes = Object.fromEntries(runtimeHosts.map((host) => [host, 0]));
for (const entry of publicEntries) {
  const temp = await mkdtemp(join(tmpdir(), "pstdio-psx-pilot-"));
  try {
    if (!entry.extensionId) throw new Error("Catalog entry has no extension ID.");
    const release = await client.latest(entry.extensionId, EXTENSION_API_VERSION);
    await client.prepare(release, temp);
    if (!(await client.preview(release))) throw new Error("The release has no public contribution preview.");
    if (entry.default) {
      const missing: string[] = [];
      for (const host of runtimeHosts) {
        const bundle = release.bundles?.find(
          (bundle) => bundle.host === host && bundle.sourceSha256 === release.sha256,
        );
        if (!bundle) missing.push(host);
        else initialRuntimeBytes[host]! += bundle.sizeBytes;
      }
      if (missing.length) throw new Error(`Initial tool has no verified runtime variant for ${missing.join(", ")}.`);
    }
    const nativeBundle = release.bundles?.find((bundle) => bundle.host === releaseBundleHost());
    if (nativeBundle) await client.downloadBundle(release, nativeBundle);
    console.log(`${release.id}@${release.version} ${release.sha256}`);
  } catch (error) {
    errors.push(new Error(`${entry.installName}: ${error instanceof Error ? error.message : String(error)}`));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
if ((await client.versions("pstdio.github")).length)
  errors.push(new Error("Internal GitHub extension is in the registry."));
if (errors.length) throw new AggregateError(errors, "PSX catalog qualification failed.");
console.log(`Verified ${publicEntries.length} public releases for host API ${EXTENSION_API_VERSION}.`);
console.log(JSON.stringify({ initialRuntimeBytes }));
