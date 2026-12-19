import type { ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionReleaseBundleSchema, type PackageIdentity } from "pstdio-extensions/distribution";

type ReleaseSource = PackageIdentity & { bytes: Uint8Array };

export const buildRegistryReleaseArtifacts = async (
  root: string,
  source: ReleaseSource,
  artifacts: { runtime: boolean; preview: boolean },
  mode?: ExtensionApiMode,
) => {
  const work = await mkdtemp(join(tmpdir(), "pstdio-release-runtime-"));
  const archive = join(work, "source.tgz");
  try {
    await Bun.write(archive, source.bytes);
    const child = Bun.spawn(
      [
        process.execPath,
        join(root, "packages/pstdio-api/scripts/prepare-release-bundle.ts"),
        archive,
        work,
        ...(mode ? [mode.storage] : []),
        ...Object.entries(artifacts).filter(([, enabled]) => enabled).map(([name]) => name),
      ],
      {
        cwd: join(root, "packages/pstdio-api"),
        env: {
          ...process.env,
          PSTDIO_HOME: join(work, "home"),
          ...(!artifacts.runtime ? { PSTDIO_EXTENSION_WEBVIEW_BUILDS: "0" } : {}),
        },
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    const exitCode = await child.exited;
    if (exitCode !== 0) throw new Error(`Release preparation failed for ${source.id}@${source.version} (${exitCode}).`);
    const descriptor = artifacts.runtime
      ? extensionReleaseBundleSchema.parse(await Bun.file(join(work, "runtime.json")).json())
      : undefined;
    if (descriptor && descriptor.sourceSha256 !== source.sha256)
      throw new Error("Runtime preparation used a different source.");
    return {
      runtime: descriptor ? { descriptor, bytes: await Bun.file(join(work, "runtime.tgz")).bytes() } : undefined,
      preview: artifacts.preview ? await Bun.file(join(work, "preview.json")).bytes() : undefined,
    };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
};

export const buildReleaseRuntimeArtifact = async (root: string, source: ReleaseSource, mode: ExtensionApiMode) =>
  (await buildRegistryReleaseArtifacts(root, source, { runtime: true, preview: false }, mode)).runtime!;
