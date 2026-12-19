import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { contributionPreviewRows } from "pstdio-api-contracts";
import { type ExtensionApiMode, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { type ExtensionDiagnostic, loadExtensionPackage, normalizeExtensionSources } from "pstdio-extensions";
import { packageSha256, readContributionPreview } from "pstdio-extensions/distribution";
import { installExtensionSource } from "./install-extension-source";
import { exportPreparedReleaseBundle } from "./prepared-release-bundle";
import { assembleReleaseExtensionMetadata } from "./workbench-metadata-assembly";

/** Runs in the publishing command's credential-free child, and in credential-free CI preparation. */
export const prepareRegistryPublication = async (
  source: string,
  output: string,
  options: { runtime: boolean; preview: boolean; extensionApiMode?: ExtensionApiMode } = {
    runtime: true,
    preview: true,
  },
) => {
  const extensionApiMode = options.extensionApiMode ?? recordsExtensionApi;
  const stage = await mkdtemp(join(tmpdir(), "pstdio-publish-prepare-"));
  try {
    await mkdir(output, { recursive: true });
    const installed = await installExtensionSource({
      extensionApiMode,
      source,
      repoPath: stage,
      env: { ...process.env, PSTDIO_HOME: join(stage, "home") },
    });
    if (!installed.preparedRevision) throw new Error("Extension preparation did not produce a runnable revision.");
    const bytes = await Bun.file(source).bytes();
    const sourceSha256 = packageSha256(bytes);
    await Bun.write(join(output, "package.tgz"), bytes);
    if (options.runtime) {
      const artifact = await exportPreparedReleaseBundle(installed.preparedRevision, sourceSha256);
      await Bun.write(join(output, "runtime.tgz"), artifact.bytes);
      await Bun.write(join(output, "runtime.json"), JSON.stringify(artifact.descriptor));
    }
    if (options.preview) {
      const diagnostics: ExtensionDiagnostic[] = [];
      const loaded = await loadExtensionPackage({ path: installed.targetPath }, diagnostics, {
        preparedRevision: installed.preparedRevision,
        definitionOnly: true,
        extensionApiMode,
      });
      const runtime = normalizeExtensionSources(loaded ? [loaded] : [], diagnostics, { isolatedSource: true });
      if (!loaded || runtime.diagnostics.some((item) => item.severity === "error"))
        throw new Error("Contribution preview preparation failed.");
      const extensionId = loaded.manifest.id;
      const metadata = assembleReleaseExtensionMetadata(runtime, { extensionId, installName: installed.installName });
      const preview = new TextEncoder().encode(
        JSON.stringify({
          schemaVersion: 1,
          extensionId,
          version: loaded.manifest.version,
          sourceSha256,
          contributions: contributionPreviewRows(metadata, extensionId),
        }),
      );
      readContributionPreview(preview, { id: extensionId, version: loaded.manifest.version, sha256: sourceSha256 });
      await Bun.write(join(output, "preview.json"), preview);
    }
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
};
