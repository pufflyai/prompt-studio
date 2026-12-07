import { join } from "node:path";
import { contributionPreviewRows } from "pstdio-api-contracts";
import { type ExtensionDiagnostic, loadExtensionPackage, normalizeExtensionSources } from "pstdio-extensions";
import { packageSha256, readContributionPreview } from "pstdio-extensions/distribution";
import { installExtensionSource } from "../src/features/extensions/install-extension-source";
import { exportPreparedReleaseBundle } from "../src/features/extensions/prepared-release-bundle";
import { assembleAvailableExtensionMetadata } from "../src/features/extensions/workbench-metadata-assembly";

const [source, output, ...artifacts] = Bun.argv.slice(2);
if (!source || !output || !process.env.PSTDIO_HOME)
  throw new Error("Bundle preparation requires a source archive, output folder, and isolated PSTDIO_HOME.");

const installed = await installExtensionSource({ source, repoPath: output });
if (!installed.preparedRevision) throw new Error("Extension preparation did not produce a runnable revision.");
const sourceSha256 = packageSha256(await Bun.file(source).bytes());

if (artifacts.includes("runtime") || artifacts.length === 0) {
  const artifact = await exportPreparedReleaseBundle(installed.preparedRevision, sourceSha256);
  await Bun.write(join(output, "runtime.tgz"), artifact.bytes);
  await Bun.write(join(output, "runtime.json"), JSON.stringify(artifact.descriptor));
}

if (artifacts.includes("preview")) {
  const diagnostics: ExtensionDiagnostic[] = [];
  const loaded = await loadExtensionPackage({ path: installed.targetPath }, diagnostics, {
    preparedRevision: installed.preparedRevision,
    definitionOnly: true,
  });
  const runtime = normalizeExtensionSources(loaded ? [loaded] : [], diagnostics);
  if (!loaded || runtime.diagnostics.some(({ severity }) => severity === "error"))
    throw new Error(
      `Contribution preview preparation failed: ${runtime.diagnostics.map(({ message }) => message).join("; ")}`,
    );
  const extensionId = loaded.manifest.id;
  const metadata = assembleAvailableExtensionMetadata({}, runtime, { extensionId, installName: installed.installName });
  const bytes = new TextEncoder().encode(
    JSON.stringify({
      schemaVersion: 1,
      extensionId,
      version: loaded.manifest.version,
      sourceSha256,
      contributions: contributionPreviewRows(metadata, extensionId),
    }),
  );
  readContributionPreview(bytes, { id: extensionId, version: loaded.manifest.version, sha256: sourceSha256 });
  await Bun.write(join(output, "preview.json"), bytes);
}
