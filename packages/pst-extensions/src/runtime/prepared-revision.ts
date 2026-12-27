import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import {
  type ExtensionApiMode,
  legacyExtensionApi,
  recordsExtensionApi,
  sameExtensionApi,
} from "pst-api-contracts/extension-host";
import { supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { resolvePstHome } from "pst-paths";
import type { ExtensionDiagnostic } from "../types/runtime";
import { canLoadOnProvider } from "./host-api-compatibility";
import type { ExtensionApiProvider, PackageManifest } from "./package-manifest";
import { isPreparationHost, type PreparationOptions, runExtensionPreparation } from "./preparation-client";
import { PreparationUnavailableError } from "./preparation-error";
import { runtimeHostKey } from "./runtime-cache";

// Bump when runtime bundling, or revision/webview formats change.
export const PREPARATION_FORMAT = 4;
// Bump when the file layout of a prepared copy changes. Release bundles carry no layout,
// so this stays out of their host and published bundles remain usable.
export const SNAPSHOT_FORMAT = 2;
export const preparationHostIdentity = (mode: ExtensionApiMode = recordsExtensionApi) => {
  // Retain the shipping host's identity for existing PGlite snapshots.
  const executable = mode.storage === "legacy" ? runtimeHostKey : `${runtimeHostKey}-${mode.storage}`;
  return [PREPARATION_FORMAT, SNAPSHOT_FORMAT, mode.apiVersion, executable, process.platform, process.arch].join(":");
};
// A release runtime is compiled once for every executable sharing this identity.
export const releaseBundleHost = (mode: ExtensionApiMode = recordsExtensionApi) =>
  [PREPARATION_FORMAT, mode.apiVersion, Bun.version, Bun.revision, process.platform, process.arch].join(":");
export const releaseBundleManifest = "release-bundle.json";
export const revisionDigest = (value: string) => createHash("sha256").update(value).digest("hex");
// Revision ids name cache folders that agent executables start from. 64 bits stay unique
// across revisions while leaving room within Windows' path limit.
export const revisionId = (value: string) => revisionDigest(value).slice(0, 16);
export const sourceRevisionId = (contentKey: string, mode: ExtensionApiMode) =>
  revisionId(`${contentKey}:${preparationHostIdentity(mode)}`);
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

const compatibleBundle = (
  host: string,
  enginesPstdio: string,
  target: string,
  acceptsTarget: typeof supportsExtensionApiVersion,
) => {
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
    acceptsTarget(enginesPstdio, api) &&
    Bun.semver.order(builtFor, api) <= 0
  );
};

// A new download always needs explicit support for the target API.
export const compatibleReleaseHost = (host: string, enginesPstdio: string, target = releaseBundleHost()) =>
  compatibleBundle(host, enginesPstdio, target, supportsExtensionApiVersion);

// A release install has no dependency tree to rebuild from. Additive API updates can
// keep its verified runtime, but format, Bun build, platform and architecture must match.
export const runsOnThisHost = (
  revision: PreparedExtensionRevision | null,
  mode: ExtensionApiMode = revision?.extensionApiMode ?? legacyExtensionApi,
) => {
  if (!revision) return false;
  if (!sameExtensionApi(revision.extensionApiMode ?? legacyExtensionApi, mode)) return false;
  if (revision.host === preparationHostIdentity(mode))
    return (
      typeof revision.manifest?.enginesPstdio === "string" && canLoadOnProvider(revision.manifest.enginesPstdio, mode)
    );
  if (!revision.prebuiltRelease) return false;
  try {
    const bundle = JSON.parse(readFileSync(join(dirname(revision.packagePath), releaseBundleManifest), "utf8"));
    return (
      typeof bundle.host === "string" &&
      typeof revision.manifest.enginesPstdio === "string" &&
      compatibleBundle(bundle.host, revision.manifest.enginesPstdio, releaseBundleHost(mode), (declared) =>
        canLoadOnProvider(declared, mode),
      )
    );
  } catch {
    return false;
  }
};

// A new executable must rebundle local code. Use the last adopted copy, because
// the editable folder can contain changes the user has not reloaded.
const compatibleSourceSnapshot = (
  revision: PreparedExtensionRevision | null,
  mode: ExtensionApiMode,
  converting = false,
) => {
  if (
    !revision ||
    revision.prebuiltRelease ||
    typeof revision.host !== "string" ||
    revision.host === preparationHostIdentity(mode)
  )
    return false;
  // Through 0.50 the snapshot layout was implicit. Both layouts store the
  // absolute package path, so the new worker can read either as source.
  const fields = revision.host.split(":");
  const legacy = fields.length === 5;
  if (legacy) fields.splice(1, 0, "");
  const [format, layout, api, executable, platform, arch, extra] = fields;
  const declared = revision.manifest?.enginesPstdio;
  // A 0.7 pointer without a provider was created on PGlite. Only activation
  // can convert it to Records. Older dual-range snapshots predate that split.
  if (
    !converting &&
    api === mode.apiVersion &&
    !sameExtensionApi(revision.extensionApiMode ?? legacyExtensionApi, mode)
  )
    return false;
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
    (api === mode.apiVersion || supportsExtensionApiVersion(declared, api)) &&
    canLoadOnProvider(declared, mode) &&
    Bun.semver.order(api, mode.apiVersion) <= 0
  );
};

export const canRebuildAdoptedSource = (revision: PreparedExtensionRevision | null, mode: ExtensionApiMode) =>
  (!revision?.extensionApiMode || sameExtensionApi(revision.extensionApiMode, mode)) &&
  compatibleSourceSnapshot(revision, mode);

export const rebuildAdoptedSource = async (
  sourcePath: string,
  previous: PreparedExtensionRevision,
  extensionApiMode: ExtensionApiMode,
) => {
  // An unchanged installation can retain its verified origin. Check the original
  // inputs again after preparation so an edit during the build cannot be adopted.
  const key = previous.contentKey && sourceRevisionId(previous.contentKey, extensionApiMode);
  const sameProvider = sameExtensionApi(previous.extensionApiMode ?? legacyExtensionApi, extensionApiMode);
  const unchanged = sameProvider && key && (await inspectExtensionLoadKey(sourcePath, extensionApiMode)) === key;
  const inputs = unchanged ? sourcePath : previous.packagePath;
  // Absolute imports can still resolve outside a snapshot. Never run their new
  // contents under the adopted identity or grant them its verified origin.
  const changed = "The adopted extension inputs have changed. Review the source and use Reload to accept it.";
  if (!key || (!unchanged && (await inspectExtensionLoadKey(inputs, extensionApiMode)) !== key))
    throw new Error(changed);
  const prepared = await prepareExtensionRevision(inputs, { priority: "requested", extensionApiMode });
  if (prepared.contentKey !== previous.contentKey) throw new Error(changed);
  // Never publish a partial set. Missing outputs go through initial webview completion.
  const priorViews = sameProvider ? previous.webviews : undefined;
  const files = Object.values(priorViews ?? {}).map((view) => access(join(view.distDir, "module.js")));
  const webviews = await Promise.all(files).then(
    () => priorViews,
    () => undefined,
  );
  const revision = { ...prepared, sourceHash: previous.sourceHash, webviews };
  await acceptPreparedRevision(sourcePath, revision, { expectedState: preparedRevisionState(previous) });
  return revision;
};

const readPointer = async (sourcePath: string): Promise<PreparedExtensionRevision | null> => {
  try {
    return JSON.parse(await readFile(acceptedRevisionPath(sourcePath), "utf8"));
  } catch {
    return null;
  }
};

// Inspecting an adopted source must not start a build or import disabled code.
const inspectAcceptance = async (revision: PreparedExtensionRevision | null, mode: ExtensionApiMode) => {
  if (!revision) return null;
  try {
    // A pre-provider pointer belongs to PGlite. A dual-range 0.6 source may
    // be rebuilt for Records, but its original executable must never be reused.
    if (canRebuildAdoptedSource(revision, mode)) {
      revision.extensionApiMode ??= mode;
      return revision;
    }
    if (!runsOnThisHost(revision, mode)) return null;
    revision.extensionApiMode ??= legacyExtensionApi;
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
export const readAcceptedRevision = async (sourcePath: string, mode: ExtensionApiMode = recordsExtensionApi) =>
  inspectAcceptance(await readPointer(sourcePath), mode);

// Only activation may move adopted inputs from PGlite to Records. Never let a
// provider change turn an installed extension into a first import of the live tree.
export const readRevisionForActivation = async (sourcePath: string, mode: ExtensionApiMode) => {
  const prior = await readPointer(sourcePath);
  if (!prior || mode.storage !== "records" || prior.extensionApiMode?.storage === "records")
    return inspectAcceptance(prior, mode);
  if (compatibleSourceSnapshot(prior, mode, true)) {
    try {
      return await rebuildAdoptedSource(sourcePath, prior, mode);
    } catch (error) {
      if (error instanceof PreparationUnavailableError) throw error;
    }
  }
  // Release installs have no rebuildable dependency tree. An evicted or
  // changed snapshot is equally unsafe. Keep the provider mismatch visible
  // to the loader so it reports Reload without importing either executable.
  prior.extensionApiMode ??= legacyExtensionApi;
  return prior;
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
