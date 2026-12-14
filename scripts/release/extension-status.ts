import { join } from "node:path";
import getReleasePlan from "@changesets/get-release-plan";
import {
  createRegistryClient,
  packExtension,
  type RegistryRelease,
  registryVersionSchema,
} from "pstdio-extensions/distribution";
import { currentCatalogMetadata, extensionReleaseTargets } from "./extension-release-targets";
import { requiredExtensionRuntimeHosts } from "./extension-runtime-hosts";

export const extensionStatus = (
  { version, sha256, manifest }: { version: string; sha256: string; manifest: Record<string, unknown> },
  releases: RegistryRelease[],
  hosts: string[],
  next?: string,
) => {
  const latest = releases
    .filter((r) => !r.withdrawn && !r.version.includes("-"))
    .sort((a, b) => Bun.semver.order(b.version, a.version))[0]?.version;
  const existing = releases.find((r) => r.version === version);
  const result = (action: string, reason: string) => ({ action, latest, reason });
  if (!registryVersionSchema.safeParse(version).success) return result("Review", "Unsupported PSX version");
  if (existing?.withdrawn) return result("Review", "Withdrawn version");
  if (latest && Bun.semver.order(latest, version) > 0) return result("Review", "Checkout behind PSX");
  if (next && releases.some((r) => r.version === next)) return result("Review", "Planned version already used");
  if (next) return result("Version", "Pending Changesets");
  if (!existing) return result("Publish", "Unpublished version");
  if (existing.sha256 !== sha256) return result("Review", "Package changed without a Changeset");

  const repairs = [];
  if (!existing.preview) repairs.push("preview");
  if (!currentCatalogMetadata(existing, manifest)) repairs.push("metadata");
  for (const host of hosts) {
    if (!existing.bundles?.some((bundle) => bundle.host === host && bundle.sourceSha256 === sha256))
      repairs.push(`runtime for ${host.split(":").slice(-2).join("-")}`);
  }
  return repairs.length ? result("Repair", `Check ${repairs.join(", ")}`) : result("Current", "");
};

if (import.meta.main) {
  const root = process.cwd();
  const registry = process.env.PSTDIO_EXTENSION_REGISTRY || "https://base.prompt.studio/psx";
  const client = createRegistryClient(registry);
  const targets = await extensionReleaseTargets(root);
  const hosts = await requiredExtensionRuntimeHosts(root);
  const { releases } = await getReleasePlan(root);
  const rows = [];
  for (const target of targets) {
    const { id, name, dir, version } = target;
    const next = releases.find((r) => r.name === name && r.type !== "none")?.newVersion;
    const { sha256 } = await packExtension(join(root, dir));
    const { action, latest, reason } = extensionStatus({ ...target, sha256 }, await client.versions(id), hosts, next);
    rows.push({ Action: action, Extension: id, Local: version, PSX: latest ?? "-", Next: next ?? "-", Reason: reason });
  }
  console.table(rows);
}
