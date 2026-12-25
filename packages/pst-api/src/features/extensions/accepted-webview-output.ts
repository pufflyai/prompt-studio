import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import {
  isPreparationHost,
  type PreparedExtensionRevision,
  preparedRevisionState,
  readAcceptedRevision,
} from "pst-extensions";
import { releaseBundleViews } from "pst-extensions/distribution";
import { readPublishedWebview } from "pst-extensions/prepared-cache";
import { runExtensionPreparation } from "./extension-preparation";
import { isWebviewPublished } from "./extension-webview-build-attempt";
import {
  publishedWebviewModule,
  readWebviewBuildSignature,
  removeUnownedWebviewBuilds,
} from "./extension-webview-build-cache";
import type { CreateExtensionWebviewBuildManagerInput } from "./extension-webview-build-reporters";
import type { InstalledSourceWithManifest } from "./extension-webview-build-runner";
import { expectedWebviewBuildSource } from "./extension-webview-build-runner";
import type { loadCurrentWebviewSource } from "./extension-webview-source-load";
import { resolveManagedWebviewPaths } from "./extension-webviews";
import { readOriginalReleaseWebviews } from "./prepared-release-bundle";
import { matchesPreparedReleaseSource } from "./release-working-copy";

const isPublished = (distDir: string, artifact: { id: string; distDir: string }) => {
  const expected = `prepared:${artifact.id}`;
  const published = readPublishedWebview(distDir);
  if (published?.revision !== expected) return false;
  return published.distDir === distDir
    ? readWebviewBuildSignature(distDir) === expected
    : published.distDir === artifact.distDir && existsSync(publishedWebviewModule(published.distDir));
};

export const publishAcceptedWebviews = async (
  row: InstalledSourceWithManifest,
  cacheRoot: string,
  accepted: PreparedExtensionRevision,
  webviewId?: string,
) => {
  if (!accepted.webviews) return false;
  const views = accepted.webviews;
  const ids = webviewId ? [webviewId] : Object.keys(views);
  if (!ids.every((id) => views[id])) return false;
  const missing = ids.filter(
    (id) =>
      !isPublished(
        resolveManagedWebviewPaths({ installedExtensionId: row.id, webviewCacheRoot: cacheRoot, webviewId: id })
          .distDir,
        views[id]!,
      ),
  );
  if (!missing.length) return true;
  return runExtensionPreparation<boolean>("runtime.publish-webviews", {
    sourcePath: row.source_path,
    expectedState: preparedRevisionState(accepted),
    outputs: missing.map((id) => ({
      id,
      distDir: resolveManagedWebviewPaths({ installedExtensionId: row.id, webviewCacheRoot: cacheRoot, webviewId: id })
        .distDir,
    })),
  });
};

export const hasAcceptedWebviews = async (
  row: InstalledSourceWithManifest | null,
  cacheRoot: string,
  viewId?: string,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  const accepted = row ? await readAcceptedRevision(row.source_path, extensionApiMode) : null;
  return !!(row && accepted && (await publishAcceptedWebviews(row, cacheRoot, accepted, viewId)));
};

const hasBundledWebviews = (revision: PreparedExtensionRevision) => {
  if (!revision.webviews) return false;
  const bundleViews = join(dirname(revision.packagePath), releaseBundleViews);
  return Object.values(revision.webviews).every(
    (view) => dirname(view.distDir) === bundleViews && existsSync(publishedWebviewModule(view.distDir)),
  );
};

const matchesReleaseSource = (sourcePath: string, revision: PreparedExtensionRevision) => {
  const input = { sourcePath, packagePath: revision.packagePath };
  return isPreparationHost
    ? runExtensionPreparation<boolean>("source.matches-release", input)
    : matchesPreparedReleaseSource(input);
};

export const matchingReleaseRevision = async (sourcePath: string, revision: PreparedExtensionRevision) => {
  if (!revision.prebuiltRelease || !revision.webviews || !(await matchesReleaseSource(sourcePath, revision))) return;
  if (hasBundledWebviews(revision)) return revision;
  const original = { ...revision, webviews: await readOriginalReleaseWebviews(revision) };
  if (hasBundledWebviews(original)) return original;
};

export const retainAcceptedWebviews = async (
  row: InstalledSourceWithManifest | null,
  cacheRoot: string,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (!row) return;
  const revision = await readAcceptedRevision(row.source_path, extensionApiMode);
  if (!revision?.webviews) return;
  const views = Object.keys(revision.webviews);
  if (!views.length) return views;
  if (
    revision.prebuiltRelease &&
    hasBundledWebviews(revision) &&
    (await matchesReleaseSource(row.source_path, revision)) &&
    (await publishAcceptedWebviews(row, cacheRoot, revision))
  )
    return views;
};

export const notifyAcceptedWebviewPublication = async (
  report: CreateExtensionWebviewBuildManagerInput["reportPublication"],
  current: NonNullable<Awaited<ReturnType<typeof loadCurrentWebviewSource>>>,
  cacheRoot: string,
  loadCurrent: () => ReturnType<typeof loadCurrentWebviewSource>,
) => {
  if (!report) return;
  const accepted = await readAcceptedRevision(
    current.row.source_path,
    current.snapshot.loaded.preparedRevision?.extensionApiMode ?? legacyExtensionApi,
  );
  if (!accepted || !Object.keys(accepted.webviews ?? {}).length) return;
  const state = preparedRevisionState(accepted);
  const publicationId = `webviews:${state}`;
  while (true) {
    const latest = await loadCurrent();
    if (
      !latest ||
      latest.row.source_path !== current.row.source_path ||
      latest.row.source_hash !== current.row.source_hash ||
      latest.snapshot.loadKey !== current.snapshot.loadKey ||
      latest.snapshot.loaded.preparedRevision?.id !== accepted.id
    )
      return;
    const selected = await readAcceptedRevision(
      current.row.source_path,
      current.snapshot.loaded.preparedRevision?.extensionApiMode ?? legacyExtensionApi,
    );
    if (!selected || preparedRevisionState(selected) !== state) return;
    if (
      !Object.entries(selected.webviews!).every(([id, artifact]) =>
        isPublished(
          resolveManagedWebviewPaths({
            installedExtensionId: latest.row.id,
            webviewCacheRoot: cacheRoot,
            webviewId: id,
          }).distDir,
          artifact,
        ),
      )
    )
      return;
    if ((await report(latest.row.id, publicationId, expectedWebviewBuildSource(latest.row))) !== "source-changed")
      return;
  }
};

// The first real asset request makes an extension eligible for subsequent
// watcher checks. Keep serving the last accepted publication during that check.
export const createWebviewUsage = (
  cacheRoot: string,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
  whenQuiet?: (run: () => void) => () => void,
) => {
  const opened = new Set<string>();
  // Status widgets request their assets before the restored editor can open.
  // Serve a verified publication now. Only its speculative source check can wait.
  const deferred = new Map<string, () => void>();
  let starting = Boolean(whenQuiet);
  const cancel = whenQuiet?.(() => {
    starting = false;
    for (const check of deferred.values()) check();
    deferred.clear();
  });
  return {
    opened,
    dispose: () => {
      cancel?.();
      deferred.clear();
      opened.clear();
    },
    serveAccepted: async (row: InstalledSourceWithManifest, viewId: string | undefined, check: () => void) => {
      const firstUse = !opened.has(row.source_path);
      opened.add(row.source_path);
      // Repair the selected accepted publication first. A legacy serving bundle can
      // still open while its source/dependency fingerprints are checked in the background.
      const accepted = await hasAcceptedWebviews(row, cacheRoot, viewId, extensionApiMode);
      if (!accepted && !(viewId && isWebviewPublished(cacheRoot, row.id, viewId))) return false;
      // An earlier check may have finished without persisting its result. Retry that
      // result in the background on access, including after this source's first use.
      if (viewId && (firstUse || !accepted)) {
        if (starting && accepted && !row.last_error_json) deferred.set(row.source_path, check);
        else {
          deferred.delete(row.source_path);
          check();
        }
      }
      return true;
    },
    reconcile: async (rows: InstalledSourceWithManifest[], check: (id: string) => Promise<unknown>) => {
      const paths = new Set(rows.map((row) => row.source_path));
      for (const path of opened) {
        if (paths.has(path)) continue;
        opened.delete(path);
        deferred.delete(path);
      }
      removeUnownedWebviewBuilds(
        cacheRoot,
        rows.map((row) => row.id),
      );
      await Promise.all(
        rows.map(async (row) => {
          // Restore missing accepted output even when the webview has never been opened.
          if (!(await hasAcceptedWebviews(row, cacheRoot, undefined, extensionApiMode)) && opened.has(row.source_path))
            await check(row.id);
        }),
      );
    },
  };
};
