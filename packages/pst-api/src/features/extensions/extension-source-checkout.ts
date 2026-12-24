import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ExtensionApiMode, legacyExtensionApi } from "pst-api-contracts/extension-host";
import { isPreparationHost } from "pst-extensions";
import { createRegistryClient, ExtensionRegistryError } from "pst-extensions/distribution";
import { bundledStarter, initialRegistryRelease } from "./extension-bootstrap";
import { requireExtensionRegistry } from "./extension-catalog";
import { extensionInstallConcurrency } from "./extension-install-concurrency";
import { runExtensionPreparation } from "./extension-preparation";
import type { InstallExtensionSourceInput, PreparedNamedInstallSource } from "./install-extension-source-types";
import { trackPreparationStage } from "./preparation-stages";
import { resolveRegistrySource } from "./resolve-install-source";

export const prepareNamedSource = async (
  name: string,
  tempDir: string,
  explicitRef?: string,
  signal?: AbortSignal,
  hostReleaseRef?: string,
  initial = false,
  extensionApiMode: ExtensionApiMode = legacyExtensionApi,
) => {
  if (explicitRef || !/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(name))
    throw new ExtensionRegistryError("Use a full PSX ID (publisher.name) or install a branch from a GitHub URL.");
  const seed = initial && bundledStarter(name, extensionApiMode);
  if (seed)
    return resolveRegistrySource(
      { source: name, extensionApiMode, signal, skipRuntimeBundle: seed.skipRuntimeBundle },
      seed,
      tempDir,
    );
  const url = requireExtensionRegistry({ source: "registry", ref: hostReleaseRef ?? "" });
  const release = initial && (await initialRegistryRelease(url, name, signal, extensionApiMode));
  return resolveRegistrySource(
    { source: name, extensionApiMode, signal },
    {
      url,
      id: name,
      release: release || (await createRegistryClient(url).latest(name, extensionApiMode.apiVersion, signal)),
    },
    tempDir,
  );
};

type SharedCheckoutOptions = {
  extensionApiMode?: ExtensionApiMode;
  leaseId?: string;
  hostReleaseRef?: string;
  initial?: boolean;
  ref?: string;
  signal?: AbortSignal;
};
const prepareSharedCheckoutInWorker = async (names: string[], options: SharedCheckoutOptions) => {
  const { signal, ...data } = options;
  const checkout = await runExtensionPreparation<{
    id: string;
    sources: Record<string, PreparedNamedInstallSource>;
  }>("checkout.shared", { names, options: data, id: crypto.randomUUID() }, { signal });
  return {
    retain: () => {},
    prepareNamedSource: async (name: string, _tempDir?: string, _ref?: string, signal?: AbortSignal) => {
      signal?.throwIfAborted();
      const prepared = checkout.sources[name];
      if (!prepared) throw new Error(`No prepared checkout for extension: ${name}`);
      return prepared;
    },
    cleanup: () => {
      void runExtensionPreparation("checkout.dispose", { id: checkout.id }).catch(() => {});
    },
  };
};

export const createSharedNamedSourceCheckout = async (
  names: string[],
  options: SharedCheckoutOptions = {},
): Promise<{
  prepareNamedSource: NonNullable<InstallExtensionSourceInput["prepareNamedSource"]>;
  cleanup: () => void;
  retain?: () => void;
}> => {
  if (isPreparationHost) return prepareSharedCheckoutInWorker(names, options);
  const tempDir = mkdtempSync(join(tmpdir(), "pstdio-extension-shared-"));
  const stage = trackPreparationStage([tempDir], options.leaseId);
  const retain = stage.handoff;
  const cleanup = () => {
    rmSync(tempDir, { recursive: true, force: true });
    stage.release();
  };

  const prepared = new Map<string, ReturnType<typeof prepareNamedSource>>();
  return {
    cleanup,
    retain,
    prepareNamedSource: (name: string, _tempDir: string, ref?: string, signal?: AbortSignal) => {
      let source = prepared.get(name);
      if (!source) {
        source = prepareNamedSource(
          name,
          join(tempDir, name),
          ref,
          signal,
          options.hostReleaseRef,
          options.initial,
          options.extensionApiMode,
        );
        prepared.set(name, source);
      }
      return source;
    },
  };
};

export const prepareCheckoutSources = async (
  names: string[],
  prepare: NonNullable<InstallExtensionSourceInput["prepareNamedSource"]>,
  ref: string | undefined,
  signal: AbortSignal,
) => {
  const sources: Record<string, PreparedNamedInstallSource> = {};
  // Each name owns a directory. Wait for every write in a batch before
  // handing off the checkout or letting the caller remove it on failure.
  const distinct = [...new Set(names)];
  for (let i = 0; i < distinct.length; i += extensionInstallConcurrency) {
    const batch = distinct.slice(i, i + extensionInstallConcurrency);
    const results = await Promise.allSettled(
      batch.map(async (name) => {
        signal.throwIfAborted();
        return { name, source: await prepare(name, "", ref, signal) };
      }),
    );
    signal.throwIfAborted();
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      sources[result.value.name] = result.value.source;
    }
  }
  return sources;
};
