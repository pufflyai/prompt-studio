import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { stopExtensionPreparation } from "pstdio-extensions";
import { releaseBundleHost } from "pstdio-extensions/distribution";
import { checkExtensionSource, hashExtensionSource, loadExtensionSource } from "./extension-runtime";
import {
  exportPreparedReleaseBundle,
  importPreparedReleaseBundle,
  readWarmedExtensionRelease,
} from "./prepared-release-bundle";
import { createTestExtensionSource } from "./test-utils/create-test-extension-source";

test("source checks and accepted loads keep the selected host API through worker preparation", async () => {
  const root = await mkdtemp(join(tmpdir(), "api-selected-extension-mode-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(root, "home");
  try {
    for (const mode of [legacyExtensionApi, recordsExtensionApi]) {
      const source = createTestExtensionSource({
        root,
        installName: mode.storage,
        name: mode.storage,
        displayName: mode.storage,
        extensionApiMode: mode,
      });
      const accepted = await loadExtensionSource(source, { accepted: true, extensionApiMode: mode });
      expect(accepted.preparedRevision?.extensionApiMode).toEqual(mode);
      const check = await checkExtensionSource(source, root, { extensionApiMode: mode });
      expect(check.check.errorCount, JSON.stringify(check.check.diagnostics)).toBe(0);
      const opposite = mode.storage === "legacy" ? recordsExtensionApi : legacyExtensionApi;
      const rejected = await checkExtensionSource(source, root, { extensionApiMode: opposite });
      expect(rejected.check.diagnostics).toContainEqual(
        expect.objectContaining({ code: "extension_manifest_unsupported_api_version", severity: "error" }),
      );
      const incompatible = await loadExtensionSource(source, { accepted: true, extensionApiMode: opposite });
      expect(incompatible.preparedRevision).toBeUndefined();
      expect(incompatible.diagnostics).toContainEqual(
        expect.objectContaining({ code: "extension_manifest_unsupported_api_version", severity: "error" }),
      );
      expect(await loadExtensionSource(source, { accepted: true, extensionApiMode: mode })).toBe(accepted);
    }
  } finally {
    await stopExtensionPreparation();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});

test("prebuilt package export, import and warm-cache admission retain the selected API", async () => {
  const root = await mkdtemp(join(tmpdir(), "api-selected-release-mode-"));
  const previousHome = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(root, "home");
  try {
    for (const mode of [legacyExtensionApi, recordsExtensionApi]) {
      const source = createTestExtensionSource({
        root,
        installName: mode.storage,
        name: mode.storage,
        displayName: mode.storage,
        extensionApiMode: mode,
      });
      const loaded = await loadExtensionSource(source, { accepted: true, extensionApiMode: mode });
      const sourceSha256 = "a".repeat(64);
      const bundle = await exportPreparedReleaseBundle(loaded.preparedRevision!, sourceSha256);
      expect(bundle.descriptor.host).toBe(releaseBundleHost(mode));
      const path = join(root, `${mode.storage}.tgz`);
      await writeFile(path, bundle.bytes);
      const downloaded = { path, descriptor: bundle.descriptor, sourceSha256 };
      const revision = await importPreparedReleaseBundle(downloaded, source, hashExtensionSource(source), true, mode);
      expect(revision.extensionApiMode).toEqual(mode);
      const release = { id: loaded.metadata.id, version: loaded.metadata.version, sha256: sourceSha256 };
      expect((await readWarmedExtensionRelease(bundle.descriptor, release, mode))?.preparedRelease.id).toBe(
        revision.id,
      );
      const opposite = mode.storage === "legacy" ? recordsExtensionApi : legacyExtensionApi;
      expect(await readWarmedExtensionRelease(bundle.descriptor, release, opposite)).toBeUndefined();
      await expect(
        importPreparedReleaseBundle(downloaded, source, hashExtensionSource(source), false, opposite),
      ).rejects.toThrow("different host");
    }
  } finally {
    await stopExtensionPreparation();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    await rm(root, { recursive: true, force: true });
  }
});
