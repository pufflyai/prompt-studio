import { homedir as osHomedir } from "node:os";
import { join, resolve } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import {
  registrySourceRef,
  releaseBundleHost,
  selectReleaseBundle,
  unpackExtension,
} from "pstdio-extensions/distribution";
import { expandHomePath } from "pstdio-paths";
import { isLocalExtensionSource } from "./extension-install-paths";
import { hashExtensionSourceAsync } from "./extension-preparation";
import { prepareNamedSource } from "./extension-source-checkout";
import type { InstallExtensionSourceInput, PreparedNamedInstallSource } from "./install-extension-source-types";
import { linkedFolderRef } from "./linked-folder-source";
import { readWarmedExtensionRelease } from "./prepared-release-bundle";

const expandInstallSource = (path: string, homedir: () => string) =>
  path.startsWith("~\\") ? join(homedir(), path.slice(2)) : expandHomePath(path, homedir());
type ResolvedInstallSource =
  | ({ kind: "named"; name: string } & PreparedNamedInstallSource)
  | { kind: "local"; path: string; ref?: string };

export const resolveRegistrySource = async (
  input: InstallExtensionSourceInput,
  source: NonNullable<InstallExtensionSourceInput["registrySource"]>,
  tempDir: string,
  purpose: "install" | "prefetch" = "install",
) => {
  const { createRegistryClient } = await import("pstdio-extensions/distribution");
  const client = createRegistryClient(source.url);
  const extensionApiMode = input.extensionApiMode ?? legacyExtensionApi;
  const release = source.release ?? (await client.latest(source.id, extensionApiMode.apiVersion, input.signal));
  const descriptor = !input.skipRuntimeBundle && selectReleaseBundle(release, releaseBundleHost(extensionApiMode));
  const warmed =
    descriptor && (await readWarmedExtensionRelease(descriptor, release, extensionApiMode, input.signal, purpose));
  input.signal?.throwIfAborted();
  if (warmed) {
    const ref = registrySourceRef({
      registry: source.url.replace(/\/$/, ""),
      id: release.id,
      version: release.version,
    });
    return { ref, ...warmed };
  }
  const path = join(tempDir, "runtime.tgz");
  const [sourceResult, bundleResult] = await Promise.allSettled([
    client.prepare(release, join(tempDir, "package"), input.signal),
    descriptor &&
      client
        .downloadBundle(release, descriptor, input.signal, releaseBundleHost(extensionApiMode))
        .then(async (bytes) => {
          await Bun.write(path, bytes);
          return { path, descriptor, sourceSha256: release.sha256 };
        }),
  ]);
  // Both writers have left the staging directory before a caller can clean it up.
  if (sourceResult.status === "rejected") throw sourceResult.reason;
  if (bundleResult.status === "rejected") throw bundleResult.reason;
  const prepared = sourceResult.value;
  const runtimeBundle = bundleResult.value;
  return { ...prepared, runtimeBundle: runtimeBundle || undefined };
};

export const resolveInstallSource = async (
  input: InstallExtensionSourceInput,
  tempDir: string,
): Promise<ResolvedInstallSource> => {
  if (input.preparedSource) return { kind: "named" as const, name: input.source, ...input.preparedSource };
  if (input.registrySource)
    return {
      kind: "named" as const,
      name: input.source,
      ...(await resolveRegistrySource(input, input.registrySource, tempDir)),
    };
  const homedir = input.homedir ?? osHomedir;
  if (isLocalExtensionSource(input.source)) {
    const path = resolve(expandInstallSource(input.source, homedir));
    if (path.endsWith(".tgz")) {
      const target = join(tempDir, "package");
      await unpackExtension(await Bun.file(path).bytes(), target);
      return { kind: "local" as const, path: target, ref: path };
    }
    if (input.linkFolder)
      return {
        kind: "local" as const,
        path,
        ref: linkedFolderRef({ path, hash: await hashExtensionSourceAsync(path) }),
      };
    return { kind: "local" as const, path, ref: undefined };
  }

  const named = input.prepareNamedSource
    ? await input.prepareNamedSource(
        input.source,
        tempDir,
        input.ref,
        input.signal,
        input.hostReleaseRef,
        input.extensionApiMode,
      )
    : await prepareNamedSource(
        input.source,
        tempDir,
        input.ref,
        input.signal,
        input.hostReleaseRef,
        false,
        input.extensionApiMode,
      );
  return { kind: "named" as const, name: input.source, ...named };
};
