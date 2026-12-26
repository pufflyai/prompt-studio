import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { type ExtensionApiMode, recordsExtensionApi } from "pst-api-contracts/extension-host";
import { EXTENSION_API_VERSION, supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { resolvePstHome } from "pst-paths";
import type { ExtensionDiagnostic } from "../types/runtime";
import type { ExtensionApiProvider, PackageManifest } from "./package-manifest";
import { isPreparationHost, type PreparationOptions, runExtensionPreparation } from "./preparation-client";
import { runtimeHostKey } from "./runtime-cache";

// Bump when runtime bundling, or revision/webview formats change.
export const PREPARATION_FORMAT = 4;
// Bump when the file layout of a prepared copy changes. Release bundles carry no layout,
// so this stays out of their host and published bundles remain usable.
export const SNAPSHOT_FORMAT = 2;
export const preparationHostIdentity = () =>
  [PREPARATION_FORMAT, SNAPSHOT_FORMAT, EXTENSION_API_VERSION, runtimeHostKey, process.platform, process.arch].join(
    ":",
  );
// A release runtime is compiled once for every executable sharing this identity.
export const releaseBundleHost = (mode: ExtensionApiMode = recordsExtensionApi) =>
  [PREPARATION_FORMAT, mode.apiVersion, Bun.version, Bun.revision, process.platform, process.arch].join(":");
export const releaseBundleManifest = "release-bundle.json";
export const revisionDigest = (value: string) => createHash("sha256").update(value).digest("hex");
// Revision ids name cache folders that agent executables start from. 64 bits stay unique
// across revisions while leaving room within Windows' path limit.
export const revisionId = (value: string) => revisionDigest(value).slice(0, 16);
export const sourceRevisionId = (contentKey: string, mode: ExtensionApiMode) =>
  revisionId(`${contentKey}:${preparationHostIdentity()}:${mode.apiVersion}`);
export const preparedCacheRoot = () => join(resolvePstHome(), "cache", "extension-revisions");
export const acceptedRevisionPath = (sourcePath: string) =>
  join(preparedCacheRoot(), "accepted", `${revisionDigest(resolve(sourcePath))}.json`);
export const preparedRevisionState = (revision: PreparedExtensionRevision | null) =>
  revision
    ? revisionDigest(
        JSON.stringify([revision.id, Object.entries(revision.webviews ?? {}).sort(([a], [b]) => a.localeCompare(b))]),
      )
    : null;
export interface PreparedExtensionRevision {
  id: string;
  extensionApiMode?: ExtensionApiMode;
  host: string;
  packagePath: string;
  entryPath: string;
  sourceHash: string;
  loadKey: string;
  contentKey?: string;
  prebuiltRelease?: true;
  /** Host-owned install origin, present only for an adopted catalog retrieval. */
  verifiedInstall?: { sourcePath: string; ref: string | null };
  manifest: PackageManifest;
  diagnostics: ExtensionDiagnostic[];
  webviews?: Record<string, { id: string; distDir: string }>;
}

// Both installed and newly downloaded runtimes need explicit support for the build
// and target APIs. Matching just the previous 0.6 host does not grant Records access.
export const compatibleReleaseHost = (host: string, enginesPstdio: string, target = releaseBundleHost()) => {
  const actual = host.split(":");
  const expected = target.split(":");
  const builtFor = actual[1];
  const api = expected[1];
  if (
    actual.length !== 6 ||
    expected.length !== 6 ||
    !builtFor ||
    !api ||
    !/^\d+\.\d+\.\d+$/.test(builtFor) ||
    !/^\d+\.\d+\.\d+$/.test(api) ||
    !actual.every((value, index) => index === 1 || value === expected[index])
  )
    return false;

  return (
    supportsExtensionApiVersion(enginesPstdio, builtFor) &&
    supportsExtensionApiVersion(enginesPstdio, api) &&
    Bun.semver.order(builtFor, api) <= 0
  );
};

// A release install has no dependency tree to rebuild from. Additive API updates can
// keep its verified runtime, but format, Bun build, platform and architecture must match.
export const runsOnThisHost = (
  revision: PreparedExtensionRevision | null,
  mode: ExtensionApiMode = revision?.extensionApiMode ?? recordsExtensionApi,
) => {
  if (!revision) return false;
  if (revision.extensionApiMode && revision.extensionApiMode.apiVersion !== mode.apiVersion) return false;
  if (revision.host === preparationHostIdentity())
    return (
      typeof revision.manifest?.enginesPstdio === "string" &&
      supportsExtensionApiVersion(revision.manifest.enginesPstdio, mode.apiVersion)
    );
  if (!revision.prebuiltRelease) return false;
  try {
    const bundle = JSON.parse(readFileSync(join(dirname(revision.packagePath), releaseBundleManifest), "utf8"));
    return (
      typeof bundle.host === "string" &&
      typeof revision.manifest.enginesPstdio === "string" &&
      compatibleReleaseHost(bundle.host, revision.manifest.enginesPstdio, releaseBundleHost(mode))
    );
  } catch {
    return false;
  }
};

// A new executable must rebundle local code. Use the last adopted copy, because
// the editable folder can contain changes the user has not reloaded.
export const canRebuildAdoptedSource = (revision: PreparedExtensionRevision | null, mode: ExtensionApiMode) => {
  if (
    !revision ||
    (revision.extensionApiMode && revision.extensionApiMode.apiVersion !== mode.apiVersion) ||
    revision.prebuiltRelease ||
    typeof revision.host !== "string" ||
    revision.host === preparationHostIdentity()
  )
    return false;
  // Through 0.50 the snapshot layout was implicit. Both layouts store the
  // absolute package path, so the new worker can read either as source.
  const fields = revision.host.split(":");
  const legacy = fields.length === 5;
  if (legacy) fields.splice(1, 0, "");
  const [format, layout, api, executable, platform, arch, extra] = fields;
  const declared = revision.manifest?.enginesPstdio;
  return (
    format === String(PREPARATION_FORMAT) &&
    (legacy || layout === String(SNAPSHOT_FORMAT)) &&
    !!api &&
    // Current hosts can differ only in their executable. Only 0.6 snapshots predate explicit layouts.
    (/^0\.6\.\d+$/.test(api) || (!legacy && api === mode.apiVersion)) &&
    !!executable &&
    platform === process.platform &&
    arch === process.arch &&
    extra === undefined &&
    typeof declared === "string" &&
    supportsExtensionApiVersion(declared, api) &&
    supportsExtensionApiVersion(declared, mode.apiVersion) &&
    Bun.semver.order(api, mode.apiVersion) <= 0
  );
};

export const rebuildAdoptedSource = async (
  sourcePath: string,
  previous: PreparedExtensionRevision,
  extensionApiMode: ExtensionApiMode,
) => {
  // An unchanged installation can retain its verified origin. Check the original
  // inputs again after preparation so an edit during the build cannot be adopted.
  const key = previous.contentKey && sourceRevisionId(previous.contentKey, extensionApiMode);
  const unchanged = key && (await inspectExtensionLoadKey(sourcePath, extensionApiMode)) === key;
  const inputs = unchanged ? sourcePath : previous.packagePath;
  // Absolute imports can still resolve outside a snapshot. Never run their new
  // contents under the adopted identity or grant them its verified origin.
  const changed = "The adopted extension inputs have changed. Review the source and use Reload to accept it.";
  if (!key || (!unchanged && (await inspectExtensionLoadKey(inputs, extensionApiMode)) !== key))
    throw new Error(changed);
  const prepared = await prepareExtensionRevision(inputs, { priority: "requested", extensionApiMode });
  if (prepared.contentKey !== previous.contentKey) throw new Error(changed);
  // Never publish a partial set. Missing outputs go through initial webview completion.
  const files = Object.values(previous.webviews ?? {}).map((view) => access(join(view.distDir, "module.js")));
  const webviews = await Promise.all(files).then(
    () => previous.webviews,
    () => undefined,
  );
  const revision = { ...prepared, sourceHash: previous.sourceHash, webviews };
  await acceptPreparedRevision(sourcePath, revision, { expectedState: preparedRevisionState(previous) });
  return revision;
};

// Inspecting an adopted source must not start a build or import disabled code.
// The loader rebuilds an inherited snapshot when it actually needs its callbacks.
export const readAcceptedRevision = async (sourcePath: string, mode: ExtensionApiMode = recordsExtensionApi) => {
  try {
    const revision: PreparedExtensionRevision = JSON.parse(await readFile(acceptedRevisionPath(sourcePath), "utf8"));
    // Older pointers lack a provider. Preserve the selected API when completing
    // webviews or restoring the same revision after a failed reload.
    revision.extensionApiMode ??= mode;
    if (canRebuildAdoptedSource(revision, mode)) return revision;
    if (!runsOnThisHost(revision, mode)) return null;
    await Promise.all([
      access(revision.entryPath),
      access(join(revision.packagePath, "package.json")),
      ...Object.values(revision.webviews ?? {}).map((view) => access(join(view.distDir, "module.js"))),
    ]);
    return revision;
  } catch {
    return null;
  }
};
export const prepareExtensionRevision = async (
  sourcePath: string,
  options: PreparationOptions & { apiProvider?: ExtensionApiProvider; extensionApiMode?: ExtensionApiMode } = {},
): Promise<PreparedExtensionRevision> => {
  if (!isPreparationHost) {
    const { prepareRevision } = await import("./prepare-revision");
    return prepareRevision(sourcePath, options.apiProvider, options.extensionApiMode);
  }
  return runExtensionPreparation(
    "runtime.prepare",
    { sourcePath, apiProvider: options.apiProvider, extensionApiMode: options.extensionApiMode },
    options,
  );
};
export const acceptPreparedRevision = async (
  sourcePath: string,
  revision: PreparedExtensionRevision,
  options: PreparationOptions & { expectedId?: string | null; expectedState?: string | null } = {},
) => {
  if (!isPreparationHost) {
    const { acceptRevision } = await import("./prepare-revision");
    return acceptRevision(sourcePath, revision, options.expectedId, options.expectedState);
  }
  await runExtensionPreparation(
    "runtime.accept",
    { sourcePath, revision, expectedId: options.expectedId, expectedState: options.expectedState },
    { ...options, priority: "requested" },
  );
};
export const inspectExtensionLoadKey = async (sourcePath: string, extensionApiMode?: ExtensionApiMode) => {
  if (!isPreparationHost) {
    const { inspectRevisionLoadKeyAsync } = await import("./prepare-revision");
    return inspectRevisionLoadKeyAsync(sourcePath, extensionApiMode);
  }
  return runExtensionPreparation<string>("runtime.key", { sourcePath, extensionApiMode });
};
