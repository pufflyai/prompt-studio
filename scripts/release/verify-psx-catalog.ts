import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { createRegistryClient, selectReleaseBundle, starterExtensionIds } from "pstdio-extensions/distribution";
import { extensionReleaseTargets } from "./extension-release-targets";
import { requiredExtensionRuntimeHosts } from "./extension-runtime-hosts";

const registry = Bun.argv[2];
if (!registry) throw new Error("Usage: bun scripts/release/verify-psx-catalog.ts <registry-url>");
// Allow cold registry requests the same time as release packaging.
const requestTimeoutMs = 60_000;
const client = createRegistryClient(registry, requestTimeoutMs);
const health = await fetch(`${registry.replace(/\/$/, "")}/health`, { signal: AbortSignal.timeout(requestTimeoutMs) });
if (!health.ok || (await health.json()).status !== "ok")
  throw new Error(`Registry health check failed (${health.status}).`);

const publicEntries = await extensionReleaseTargets(join(import.meta.dir, "../.."));
for (const id of starterExtensionIds) {
  if (!publicEntries.some((entry) => entry.id === id)) throw new Error(`Missing release workspace for ${id}`);
}
if (publicEntries.length === 0) throw new Error("No public host-managed entries to verify.");
const errors: Error[] = [];
const runtimeHosts = await requiredExtensionRuntimeHosts(join(import.meta.dir, "../.."));
const initialRuntimeBytes = Object.fromEntries(runtimeHosts.map((host) => [host, 0]));
for (const entry of publicEntries) {
  const temp = await mkdtemp(join(tmpdir(), "pstdio-psx-pilot-"));
  try {
    const release = await client.latest(entry.id, EXTENSION_API_VERSION);
    await client.prepare(release, temp);
    if (!(await client.preview(release))) throw new Error("The release has no public contribution preview.");
    if (starterExtensionIds.includes(entry.id)) {
      const missing: string[] = [];
      for (const host of runtimeHosts) {
        const bundle = selectReleaseBundle(release, host);
        if (!bundle) missing.push(host);
        else initialRuntimeBytes[host]! += bundle.sizeBytes;
      }
      if (missing.length) throw new Error(`Initial tool has no verified runtime variant for ${missing.join(", ")}.`);
    }
    const nativeBundle = selectReleaseBundle(release);
    if (nativeBundle) await client.downloadBundle(release, nativeBundle);
    console.log(`${release.id}@${release.version} ${release.sha256}`);
  } catch (error) {
    errors.push(new Error(`${entry.id}: ${error instanceof Error ? error.message : String(error)}`));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}
if ((await client.versions("pstdio.github")).length)
  errors.push(new Error("Internal GitHub extension is in the registry."));
if (errors.length) throw new AggregateError(errors, "PSX catalog qualification failed.");
console.log(`Verified ${publicEntries.length} public releases for host API ${EXTENSION_API_VERSION}.`);
console.log(JSON.stringify({ initialRuntimeBytes }));
