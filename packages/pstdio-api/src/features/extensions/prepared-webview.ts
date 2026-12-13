import { createHash } from "node:crypto";
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { retainPreparedWebviews } from "pstdio-extensions/prepared-cache";
import { resolvePstdioHome, withFileMutationLock } from "pstdio-paths";
import {
  inspectManagedWebviewBuildInputsAsync,
  type ManagedWebviewBuildInputs,
  prepareManagedWebviewBuildSource,
} from "./extension-webview-build-source";
import {
  buildExtensionWebview,
  buildExtensionWebviewBatch,
  extensionWebviewBuildOptions,
} from "./extension-webview-builder";
import { readBatchedWebviewStyles, recordWebviewEntryStyle } from "./extension-webview-entry-styles";
import { trackPreparationStage } from "./preparation-stages";
import { inspectPreparedWebviewInputs } from "./prepared-webview-inputs";

// Preparation layout changes must invalidate completed artifacts as well as build inputs.
const artifactId = (signature: string) =>
  createHash("sha256")
    .update(["entry-styles-v1", signature, Bun.version, JSON.stringify(extensionWebviewBuildOptions)].join("\0"))
    .digest("hex");

export const prepareWebviewArtifact = async (
  input: {
    entryPath: string;
    packagePath: string;
    packageName: string;
    installName: string;
    buildInputs?: ManagedWebviewBuildInputs;
  },
  signal: AbortSignal,
) => {
  // The manager already inspected this candidate. Reuse those bytes for its identity;
  // the fresh post-build inspection below still rejects edits before publication.
  const buildInputs = input.buildInputs ?? (await inspectManagedWebviewBuildInputsAsync(input, signal));
  signal.throwIfAborted();
  const id = artifactId(buildInputs.signature);
  const artifact = artifactPaths(id);
  const { root, distDir, complete } = artifact;
  if (isCompleteArtifact(artifact)) {
    const retained = await retainComplete([artifact], signal);
    if (retained.has(id)) return { success: true as const, id, distDir };
  }
  const stage = join(root, `staging-${crypto.randomUUID()}`);
  mkdirSync(stage, { recursive: true });
  try {
    const source = prepareManagedWebviewBuildSource({ ...input, buildInputs, shellDir: join(stage, "source") });
    if (!source.success) throw new Error(source.details);
    const outcome = await buildExtensionWebview({ entryPath: source.entryPath, outdir: join(stage, "dist"), signal });
    if (!outcome.success) throw new Error(outcome.details);
    await Bun.sleep(0);
    signal.throwIfAborted();
    const after = await inspectManagedWebviewBuildInputsAsync(input, signal);
    signal.throwIfAborted();
    if (after.signature !== buildInputs.signature)
      throw new Error("Extension webview changed while preparing its bundle.");
    withFileMutationLock(complete, () => {
      try {
        if (JSON.parse(readFileSync(complete, "utf8")).id === id && existsSync(join(distDir, "module.js"))) return;
      } catch {}
      rmSync(distDir, { recursive: true, force: true });
      renameSync(join(stage, "dist"), distDir);
      writeFileSync(complete, JSON.stringify({ id }));
    });
    await retainComplete([artifact], signal, true);
    return { success: true as const, id, distDir };
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
};

type WebviewArtifactInput = Parameters<typeof prepareWebviewArtifact>[0];
const artifactPaths = (id: string) => {
  const root = join(resolvePstdioHome(), "cache", "prepared-webviews", id);
  return { id, root, distDir: join(root, "dist"), complete: join(root, "complete.json") };
};
const isCompleteArtifact = (artifact: ReturnType<typeof artifactPaths>) => {
  try {
    return (
      JSON.parse(readFileSync(artifact.complete, "utf8")).id === artifact.id &&
      existsSync(join(artifact.distDir, "module.js"))
    );
  } catch {
    return false;
  }
};
const retainComplete = async (
  artifacts: ReturnType<typeof artifactPaths>[],
  signal: AbortSignal,
  requireAll = false,
) => {
  const retained = new Set<string>();
  await retainPreparedWebviews(() => {
    const ids = artifacts.filter(isCompleteArtifact).map((artifact) => artifact.id);
    for (const id of ids) retained.add(id);
    if (requireAll && ids.length !== artifacts.length) throw new Error("Prepared webview is no longer available.");
    return ids;
  }, signal);
  signal.throwIfAborted();
  return retained;
};
// One child builds a candidate's managed views together. Shared dependencies are inspected
// once per package and common frontend modules are compiled once rather than once per view.
export const prepareWebviewArtifacts = async (inputs: WebviewArtifactInput[], signal: AbortSignal) => {
  if (!inputs.length) return [];
  const packagePath = inputs[0]!.packagePath;
  if (inputs.some((input) => input.packagePath !== packagePath))
    throw new Error("Webview batch must belong to one package.");
  const batch = join(resolvePstdioHome(), "cache", "prepared-webviews", `batch-${crypto.randomUUID()}`);
  const stage = trackPreparationStage([batch]);
  mkdirSync(batch, { recursive: true });
  try {
    const { sources, signatures } = await inspectPreparedWebviewInputs(inputs, join(batch, "sources"), signal);
    const artifacts = signatures.map((signature) => artifactPaths(artifactId(signature.signature)));
    signal.throwIfAborted();
    const retained = artifacts.some(isCompleteArtifact) ? await retainComplete(artifacts, signal) : new Set<string>();
    const missing = artifacts
      .map((artifact, index) => ({ artifact, index }))
      .filter(({ artifact }) => !retained.has(artifact.id));
    if (!missing.length) return artifacts;
    const entries = missing.map(({ index }) => {
      const entry = join(batch, `entry-${index}.ts`);
      const target = JSON.stringify(sources[index]!.entryPath);
      writeFileSync(
        entry,
        `export * from ${target}; import * as original from ${target}; export default original["default"];`,
      );
      return entry;
    });
    const outdir = join(batch, "dist");
    const metafilePath = join(batch, "build.json");
    const outcome = await buildExtensionWebviewBatch({ entryPaths: entries, outdir, metafilePath, signal });
    if (!outcome.success) throw new Error(outcome.details);
    signal.throwIfAborted();
    const after = await inspectPreparedWebviewInputs(inputs, join(batch, "sources"), signal);
    signal.throwIfAborted();
    if (after.signatures.some((signature, index) => signature.signature !== signatures[index]!.signature))
      throw new Error("Extension webview changed while preparing its bundle.");
    const styles = readBatchedWebviewStyles(metafilePath, outdir);
    for (const { artifact, index } of missing) {
      mkdirSync(artifact.root, { recursive: true });
      const stage = join(artifact.root, `staging-${crypto.randomUUID()}`);
      try {
        const entry = `entry-${index}.js`;
        cpSync(outdir, stage, { recursive: true });
        copyFileSync(join(stage, entry), join(stage, "module.js"));
        const stylesheet = styles.get(join(outdir, entry));
        if (stylesheet) recordWebviewEntryStyle(stage, relative(outdir, stylesheet));
        withFileMutationLock(artifact.complete, () => {
          if (!isCompleteArtifact(artifact)) {
            rmSync(artifact.distDir, { recursive: true, force: true });
            renameSync(stage, artifact.distDir);
            writeFileSync(artifact.complete, JSON.stringify({ id: artifact.id }));
          }
        });
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }
    await retainComplete(artifacts, signal, true);
    return artifacts;
  } finally {
    rmSync(batch, { recursive: true, force: true });
    stage.release();
  }
};
