import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { readAcceptedRevision, readPackageManifestMetadata, withRequestedPreparation } from "pst-extensions";
import { starterExtensionIds } from "pst-extensions/distribution";
import { resolvePstHome } from "pst-paths";
import { traceSetupPhase } from "../../lib/setup-phase";
import {
  defaultInstalledPath,
  type ResolvedDefaultEntry,
  sourceFor,
  sourceModeDefaultEntry,
  toInstallInput,
  withResolvedDefaultEntries,
} from "./default-extension-entries";
import { enqueueDefaultExtensionInstall } from "./default-extension-install-queue";
import {
  type DefaultExtensionEntry,
  type DefaultExtensionsConfig,
  resolveDefaultExtensionsConfig,
} from "./default-extensions-config";
import { bundledStarter } from "./extension-bootstrap";
import { boundExtensionInstalls, createExtensionInstallBatch } from "./extension-install-batch";
import { activatePreparedInstall, settlePreparedInstall } from "./extension-install-transaction";
import { shouldInstallDependencies } from "./install-extension-dependencies";
import {
  type createSharedNamedSourceCheckout,
  ExtensionAlreadyInstalledError,
  type InstallExtensionSourceInput,
  type InstalledExtensionSource,
  installExtensionSource,
} from "./install-extension-source";
import type { RegistryReleaseTarget } from "./warm-extension-release";

export {
  type DefaultExtensionEntry,
  type DefaultExtensionsConfig,
  resolveDefaultExtensionsConfig,
} from "./default-extensions-config";
export { syncInstalledExtensionsForProject, syncInstalledExtensionsForProjects } from "./installed-extension-sync";

type InstallDefaultExtensionsDeps = {
  extensionApiMode?: ExtensionApiMode;
  prefetchRepoDefault?: (target: RegistryReleaseTarget) => void;
  config?: DefaultExtensionsConfig;
  registerInstalledSources?: (installed: InstalledExtensionSource[]) => Promise<void>;
  env?: Record<string, string | undefined>;
  forceSourceDefaults?: boolean;
  installNames?: string[];
  installExtensionSource?: (input: InstallExtensionSourceInput) => Promise<InstalledExtensionSource>;
  onInstallFailure?: (failure: { error: unknown; installName: string; source: string }) => void;
  prepareSharedCheckout?: typeof createSharedNamedSourceCheckout;
  releaseRef?: string;
  signal?: AbortSignal;
};

type DefaultExtensionInstallMode = "refresh" | "ensure";

const needsDefaultExtensionInstall = async (
  entry: DefaultExtensionEntry,
  extensionsRoot: string,
  mode: DefaultExtensionInstallMode,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (mode === "refresh" && typeof entry !== "string" && entry.force) return true;
  if (!isInstalledUserExtension(entry, extensionsRoot)) return true;
  // Reusing a local or Git copy as a named install would relabel its provenance.
  if (starterExtensionIds.includes(sourceFor(entry))) return false;
  const installName = typeof entry === "string" ? entry : (entry.installName ?? basename(entry.source));
  const targetPath = defaultInstalledPath(entry, extensionsRoot, installName);
  const { manifest } = readPackageManifestMetadata(targetPath);
  if (!manifest || manifest.pstdio?.scope === "repo") return true;
  if (typeof entry !== "string" && entry.skipInstall) return false;
  if (!shouldInstallDependencies(targetPath)) return false;
  // Prebuilt extensions run from their accepted revision, which owns its runtime dependencies.
  return !(await readAcceptedRevision(targetPath, extensionApiMode))?.prebuiltRelease;
};

// Verify bundled defaults while the user picks their first project. Keep installation and activation project-scoped.
const prefetchRepoDefaults = (deps: InstallDefaultExtensionsDeps, entries: ResolvedDefaultEntry[]) => {
  if (!deps.prefetchRepoDefault || deps.signal?.aborted) return;
  for (const { scope, source } of entries) {
    if (scope !== "repo") continue;
    const seed = bundledStarter(source, deps.extensionApiMode);
    if (seed && !seed.skipRuntimeBundle) deps.prefetchRepoDefault({ ...seed, extensionApiMode: deps.extensionApiMode });
  }
};

const runDefaultExtensionInstall = async (
  deps: InstallDefaultExtensionsDeps,
  context: {
    config: DefaultExtensionsConfig;
    env: Record<string, string | undefined>;
  },
) => {
  const installed: InstalledExtensionSource[] = [];
  const pending: Promise<InstalledExtensionSource | undefined>[] = [];
  let complete = false;
  const reportFailure = (failure: {
    entry?: DefaultExtensionEntry;
    error: unknown;
    installName?: string;
    source: string;
  }) => {
    const installName =
      failure.installName ??
      (failure.entry && typeof failure.entry !== "string" ? failure.entry.installName : undefined) ??
      sourceFor(failure.entry ?? failure.source);
    deps.onInstallFailure?.({ error: failure.error, installName, source: failure.source });
  };

  try {
    await withResolvedDefaultEntries(
      {
        config: context.config,
        onEntryFailure: deps.onInstallFailure
          ? ({ entry, error, source }) => reportFailure({ entry, error, source })
          : undefined,
        prepareSharedCheckout: deps.prepareSharedCheckout,
        forceSourceDefaults: deps.forceSourceDefaults,
        extensionApiMode: deps.extensionApiMode,
        releaseRef: deps.releaseRef,
        signal: deps.signal,
      },
      async (entries, prepareNamedSource) => {
        // A configured target has one final owner. Later entries override earlier defaults
        // before preparation, so deferred activation cannot register a superseded intent.
        const sources = [
          ...new Map(
            entries.filter((entry) => entry.scope === "user").map((entry) => [entry.installName, entry]),
          ).values(),
        ];
        const install = deps.installExtensionSource
          ? boundExtensionInstalls(deps.installExtensionSource)
          : createExtensionInstallBatch(sources.length);
        for (const resolved of sources) {
          const request = (async () => {
            deps.signal?.throwIfAborted();
            try {
              return await traceSetupPhase("default_extensions.install", { extension: resolved.installName }, () =>
                install({
                  ...toInstallInput(resolved.entry, deps.releaseRef, deps.extensionApiMode),
                  env: context.env,
                  existsOk: !starterExtensionIds.includes(resolved.source),
                  retainBackup: Boolean(deps.registerInstalledSources),
                  prepareNamedSource,
                  signal: deps.signal,
                }),
              );
            } catch (error) {
              if (!deps.onInstallFailure) throw error;
              reportFailure({ error, installName: resolved.installName, source: resolved.source });
              return undefined;
            }
          })();
          pending.push(request);
        }
        // Every install must settle before the shared checkout can be removed.
        for (const result of await Promise.allSettled(pending)) {
          if (result.status === "rejected") throw result.reason;
          if (result.value) installed.push(result.value);
        }
        prefetchRepoDefaults(deps, entries);
      },
    );

    deps.signal?.throwIfAborted();
    complete = true;
    return installed;
  } finally {
    if (!complete) {
      // Some paired results may already be API-owned when a sibling fails or the
      // default request is cancelled. They will never reach registration.
      const results = await Promise.allSettled(pending);
      await Promise.allSettled(
        results.map((result) =>
          result.status === "fulfilled" && result.value?.installation
            ? settlePreparedInstall(result.value.installation, false)
            : Promise.resolve(),
        ),
      );
    }
  }
};

const registerPreparedDefaults = (deps: InstallDefaultExtensionsDeps, installed: InstalledExtensionSource[]) =>
  withRequestedPreparation(async () => {
    if (!deps.registerInstalledSources) return;
    try {
      // Registration can ask for missing harness defaults. Nested reads must see this batch.
      for (const source of installed) if (source.installation) await activatePreparedInstall(source.installation);
      await deps.registerInstalledSources(installed);
    } catch (error) {
      await Promise.allSettled(
        installed.map((source) =>
          source.installation ? settlePreparedInstall(source.installation, false) : Promise.resolve(),
        ),
      );
      throw error;
    }
  });

const prepareDefaultExtensions = (deps: InstallDefaultExtensionsDeps, mode: DefaultExtensionInstallMode) => {
  const env = { ...(deps.env ?? process.env) };
  return traceSetupPhase("default_extensions.request", {}, () =>
    enqueueDefaultExtensionInstall(async () => {
      return traceSetupPhase("default_extensions.active", {}, async () => {
        const config =
          deps.config ??
          (deps.installNames ? { defaultExtensions: deps.installNames } : await resolveDefaultExtensionsConfig(env));
        const entries = deps.config
          ? config.defaultExtensions
          : await Promise.all(
              config.defaultExtensions.map((entry) =>
                sourceModeDefaultEntry(entry, deps.forceSourceDefaults ?? true, deps.releaseRef, env),
              ),
            );
        const extensionsRoot = join(resolvePstHome({ env }), "extensions");
        // Missing-only requests inspect disk after startup's queued source refresh finishes.
        // Project sync discovers installed sources and keeps their recorded Git origin.
        const needsInstall = await Promise.all(
          entries.map((entry) => needsDefaultExtensionInstall(entry, extensionsRoot, mode, deps.extensionApiMode)),
        );
        const defaultExtensions = entries
          .filter((_, index) => needsInstall[index])
          .map((entry) =>
            mode === "ensure" && typeof entry !== "string"
              ? {
                  ...entry,
                  force:
                    !starterExtensionIds.includes(entry.source) && !isInstalledUserExtension(entry, extensionsRoot),
                }
              : entry,
          );
        const context = {
          config: { defaultExtensions },
          env,
        };
        const installed = await runDefaultExtensionInstall(deps, context);
        deps.signal?.throwIfAborted();
        await registerPreparedDefaults(deps, installed);
        return installed;
      });
    }, deps.signal),
  );
};

export const installDefaultExtensions = (deps: InstallDefaultExtensionsDeps = {}) =>
  prepareDefaultExtensions(deps, "refresh");

// Project creation adopts the installed tools. Runtime startup owns forced source updates.
export const installMissingDefaultExtensions = (deps: InstallDefaultExtensionsDeps = {}) =>
  prepareDefaultExtensions(deps, "ensure");

export { registerInstalledExtensionSources } from "./register-installed-extension-sources";

type InstallRepoDefaultExtensionsInput = {
  extensionApiMode?: ExtensionApiMode;
  defaultExtensions: DefaultExtensionEntry[];
  repoPath: string;
  env?: Record<string, string | undefined>;
  releaseRef?: string;
  prepareSharedCheckout?: typeof createSharedNamedSourceCheckout;
  registerInstalledSources?: InstallDefaultExtensionsDeps["registerInstalledSources"];
  beforePromote?: (source: InstalledExtensionSource) => Promise<void>;
};

// A user install refuses repo-scoped sources, so an installed user copy proves the default is
// not repo-scoped. Skipping it keeps project folders from fetching sources they never install.
const isInstalledUserExtension = (entry: DefaultExtensionEntry, extensionsRoot: string) => {
  const installName = typeof entry === "string" ? entry : (entry.installName ?? basename(entry.source));
  if (!installName || installName === "." || installName === ".." || /[\\/:]/.test(installName)) return false;
  return existsSync(join(defaultInstalledPath(entry, extensionsRoot, installName), "package.json"));
};

const materializeRepoDefault = async (
  input: InstallExtensionSourceInput,
  beforePromote: InstallRepoDefaultExtensionsInput["beforePromote"],
) => {
  let installed: InstalledExtensionSource | undefined;
  try {
    installed = await installExtensionSource(input);
    await beforePromote?.(installed);
    if (installed.installation) await activatePreparedInstall(installed.installation);
    return installed;
  } catch (error) {
    if (installed?.installation) await settlePreparedInstall(installed.installation, false);
    // The installer also resolves historical directory names and checks for concurrent installs.
    if (!(error instanceof Error) || error.name !== ExtensionAlreadyInstalledError.name) throw error;
  }
};

export const installRepoDefaultExtensions = async (input: InstallRepoDefaultExtensionsInput) => {
  const materialized: string[] = [];
  const skipped: string[] = [];
  const prepared: InstalledExtensionSource[] = [];

  const rollback = async () => {
    const results = await Promise.allSettled(
      prepared.map((source) =>
        source.installation
          ? settlePreparedInstall(source.installation, false)
          : rm(source.targetPath, { recursive: true, force: true }),
      ),
    );
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
    }
  };

  const userExtensionsRoot = join(resolvePstHome({ env: input.env }), "extensions");
  const defaultExtensions = input.defaultExtensions.filter(
    (entry) => !isInstalledUserExtension(entry, userExtensionsRoot),
  );

  try {
    await withResolvedDefaultEntries(
      {
        config: { defaultExtensions },
        extensionApiMode: input.extensionApiMode,
        releaseRef: input.releaseRef,
        prepareSharedCheckout: input.prepareSharedCheckout,
        sourceMode: true,
      },
      async (entries, prepareNamedSource) => {
        for (const resolved of entries) {
          if (resolved.scope !== "repo") continue;

          const target = join(input.repoPath, ".pstdio", "extensions", resolved.installName);
          if (existsSync(target)) {
            skipped.push(resolved.installName);
            continue;
          }

          const installInput = toInstallInput(resolved.entry, input.releaseRef, input.extensionApiMode);
          const installed = await materializeRepoDefault(
            {
              ...installInput,
              existsOk: false,
              force: false,
              prepareNamedSource,
              repoPath: input.repoPath,
              retainBackup: Boolean(input.registerInstalledSources),
            },
            input.beforePromote,
          );
          if (installed) {
            prepared.push(installed);
            materialized.push(resolved.installName);
          } else {
            skipped.push(resolved.installName);
          }
        }
      },
    );
  } catch (error) {
    await rollback();
    throw error;
  }
  // Carry the validated output through the existing registration owner before discovery
  // imports the promoted folder. Otherwise discovery accepts a runtime-only revision and
  // the first metadata request repeats the already completed frontend preparation.
  await registerPreparedDefaults(input, prepared);
  return { materialized, skipped, rollback };
};
