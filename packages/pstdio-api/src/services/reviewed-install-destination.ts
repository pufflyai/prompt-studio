import { basename, dirname, resolve } from "node:path";
import { type ExtensionApiMode, isReviewedInstallName, legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { readAcceptedRevision, readPackageManifestMetadata } from "pstdio-extensions";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { hashExtensionSourceAsync } from "../features/extensions/extension-preparation";
import {
  assertExtensionUpgradeWorkingTree,
  ExtensionUpgradeNeedsReviewError,
  readBaseline,
} from "../features/extensions/extension-upgrade-baseline";
import type { useExtensionSourceReview } from "../features/extensions/review-extension-source";
import type { ExtensionService, ExtensionUpgradeServiceDeps } from "./extension-upgrade-service";

type Review = Parameters<Parameters<typeof useExtensionSourceReview>[7]>[0];

const unchanged = (path: string, baseline: string) => {
  try {
    assertExtensionUpgradeWorkingTree(path, baseline);
    return true;
  } catch (error) {
    if (error instanceof ExtensionUpgradeNeedsReviewError) return false;
    throw error;
  }
};

const publishedCopies = async (
  service: ExtensionService,
  projectId: string,
  home: string,
  manifest: { id: string; name: string },
  incomingRef: string | null,
  incoming: NonNullable<ReturnType<typeof parseRegistrySourceRef>>,
) => {
  const root = resolve(home, "extensions");
  const records = await service.listProjectExtensionInstances(projectId);
  // Prefer an exact release, including one shared with other projects. Only a
  // private, unedited installation may be replaced with a newer release.
  return records
    .filter(
      ({ instance, installedSource: source }) =>
        !instance.enabled &&
        source.extension_id === manifest.id &&
        source.status === "loaded" &&
        source.source_kind === "registry" &&
        dirname(source.source_path) === root &&
        (isReviewedInstallName(source.install_name) ||
          source.install_name === manifest.name ||
          source.install_name === manifest.id),
    )
    .flatMap(({ instance, installedSource: source }) => {
      const ref = source.source_ref;
      if (!ref) return [];
      const current = parseRegistrySourceRef(ref);
      if (current?.registry !== incoming.registry || current.id !== incoming.id) return [];
      // Canonical installations can be adopted as defaults by another project.
      // Only replace folders allocated by a previous reviewed switch.
      if (
        ref !== incomingRef &&
        (!isReviewedInstallName(source.install_name) || Bun.semver.order(current.version, incoming.version) >= 0)
      )
        return [];
      return [{ instance, source, ref, version: current.version }];
    })
    .sort(
      (a, b) =>
        Number(b.ref === incomingRef) - Number(a.ref === incomingRef) ||
        b.instance.updated_at.localeCompare(a.instance.updated_at) ||
        b.instance.created_at.localeCompare(a.instance.created_at),
    );
};

const matchingRuntime = async (path: string, hash: string | null, extensionApiMode: ExtensionApiMode) => {
  const revision = await readAcceptedRevision(path, extensionApiMode);
  if (!revision || revision.sourceHash !== hash || (await hashExtensionSourceAsync(path)) !== hash) return;
  return revision;
};

export const reviewedInstallDestination = async (
  {
    extensionService: service,
    extensionApiMode = legacyExtensionApi,
  }: Pick<ExtensionUpgradeServiceDeps, "extensionService" | "extensionApiMode">,
  projectId: string,
  home: string,
  review: Review,
) => {
  const incoming = parseRegistrySourceRef(review.source.ref);
  if (!incoming) return;
  const { manifest } = readPackageManifestMetadata(review.source.path);
  if (!manifest || manifest.pstdio?.scope === "repo") return;
  const candidates = await publishedCopies(service, projectId, home, manifest, review.source.ref, incoming);
  for (const { instance, source, ref, version } of candidates) {
    const same = ref === review.source.ref;
    const exclusive = async () => (await service.installedSourceProjectIds(source.id)).every((id) => id === projectId);
    if (!same && !(await exclusive())) continue;
    const baseline = same ? review.upgrade.stagedFingerprint : readBaseline(home, ref);
    if (!baseline || !unchanged(source.source_path, baseline)) continue;
    const runtime = same ? await matchingRuntime(source.source_path, source.source_hash, extensionApiMode) : undefined;
    if (same && !runtime) continue;
    // Recheck under the source mutation lock after preparation and pack installation.
    const verifyBeforeActivation = async () => {
      const row = await service.getProjectExtensionInstance(projectId, instance.id);
      if (
        row?.installedSource.source_ref !== source.source_ref ||
        row.installedSource.status !== "loaded" ||
        row.installedSource.source_hash !== source.source_hash ||
        row.installedSource.source_path !== source.source_path ||
        (runtime && (await readAcceptedRevision(source.source_path, extensionApiMode))?.id !== runtime.id) ||
        (!same && !(await exclusive()))
      )
        throw new ExtensionUpgradeNeedsReviewError("The published installation changed. Review the upgrade again.");
      assertExtensionUpgradeWorkingTree(source.source_path, baseline);
    };
    if (runtime) {
      // A prebuilt release can have no dependency tree to rebuild from. Reuse
      // its accepted runtime without replacing it for other projects.
      return {
        verifyBeforeActivation,
        existing: {
          candidate: {
            installName: source.install_name,
            displayName: source.display_name,
            extensionId: source.extension_id,
            manifest: source.manifest_json,
            name: manifest.name,
            sourceHash: runtime.sourceHash,
            sourceKind: "registry" as const,
            sourcePath: source.source_path,
            sourceRef: ref,
            version,
          },
          metadata: { ...manifest, displayName: source.display_name },
        },
      };
    }
    return {
      verifyBeforeActivation,
      input: {
        installName: basename(source.source_path),
        reviewedTarget: { path: source.source_path, id: manifest.id },
        force: true,
        upgradeBase: { path: source.source_path, ref },
        upgradeFromVersion: version,
        reviewedUpgrade: { ...review.upgrade, workingFingerprint: baseline },
      },
    };
  }
};
