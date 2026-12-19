import type { Asset } from "pstdio-sync-contracts";
import { openPublishedAssets, openPublishedCatalog, type PublishedCatalogDeps } from "./catalog";
import { readPublishedPackage } from "./catalog-access";
import { packageFilesMatch, packExtension } from "./package";

export const publishedRevisionOf = (reference: string | null) =>
  reference?.startsWith("pstdio-published:") ? reference.slice("pstdio-published:".length) : null;

export const publishedSourceBaseline = async (
  deps: PublishedCatalogDeps,
  projectId: string,
  reference: string | null,
  incoming: Asset,
) => {
  const revision = publishedRevisionOf(reference);
  if (!revision) return null;
  const assets = await openPublishedAssets(deps, projectId);
  let asset: Asset | undefined = incoming.sha256 === revision ? incoming : undefined;
  if (!asset) {
    const managed = await assets.getTransfer(`team-managed:${revision}`);
    if (managed?.status === "complete" && managed.asset.sha256 === revision) asset = managed.asset;
  }
  if (!asset) {
    const pkg = await readPublishedPackage(await openPublishedCatalog(deps, projectId), revision);
    if (pkg) asset = pkg.asset;
  }
  if (!asset) return null;
  return new Response(await assets.read(asset)).blob();
};

export const sourceMatchesPublication = async (path: string, baseline: Blob | null) => {
  if (!baseline) return false;
  try {
    return await packageFilesMatch(await packExtension(path), baseline);
  } catch {
    // Files that cannot be represented as a published package still belong to
    // the local author. They must never be overwritten by automatic catch-up.
    return false;
  }
};
