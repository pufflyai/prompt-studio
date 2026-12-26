import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stageSidecar } from "../packaging/stage-sidecar";
import { inspectSidecarArtifact } from "./sidecar-artifact";

test("Packaged launches verify the binary against the exact manifest checked during build", async () => {
  const root = mkdtempSync(join(tmpdir(), "desktop-pin-"));
  try {
    const sourcePath = join(root, "source");
    writeFileSync(sourcePath, "original");
    const platform = process.platform === "win32" ? "win32" : "linux";
    const input = { resourcesPath: join(root, "resources"), platform, arch: "x64", appVersion: "1.2.3" } as const;
    const { binaryPath, manifestPath } = stageSidecar({ ...input, sourcePath, version: input.appVersion });
    await expect(inspectSidecarArtifact({ ...input, readVersion: () => "1.2.2" })).rejects.toThrow("version_mismatch");
    const { manifestChecksum } = await inspectSidecarArtifact({ ...input, readVersion: () => input.appVersion });
    const result = await Bun.build({
      entrypoints: [join(import.meta.dir, "sidecar-artifact.ts")],
      target: "node",
      format: "esm",
      outdir: root,
      define: { __PSTDIO_SIDECAR_MANIFEST_SHA256__: JSON.stringify(manifestChecksum) },
    });
    expect(result.success).toBe(true);
    const bundled: typeof import("./sidecar-artifact") = await import(pathToFileURL(result.outputs[0]!.path).href);
    let probes = 0;
    const options = {
      ...input,
      readVersion: () => {
        probes++;
        return "1.2.2";
      },
    };
    const verifier = bundled.createSidecarVerification(options);
    const signal = new AbortController().signal;
    await verifier.prepare();
    await expect(verifier.resolve(signal)).resolves.toBe(binaryPath);
    await expect(verifier.resolve(signal)).resolves.toBe(binaryPath);
    expect(probes).toBe(0);
    await expect(bundled.validateSidecarArtifact(options)).rejects.toThrow("version_mismatch");
    expect(probes).toBe(1);

    await expect(inspectSidecarArtifact({ ...options, appVersion: "1.2.4" })).rejects.toThrow("version_mismatch");
    expect(probes).toBe(1);

    // Every portable launch must still hash the executable. Replacing both writable
    // files with a mutually consistent pair must not overrule the application's pin.
    await verifier.prepare();
    writeFileSync(binaryPath, "replaced");
    await expect(verifier.resolve(signal)).rejects.toThrow("checksum_mismatch");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    manifest.checksum = createHash("sha256").update("replaced").digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    await expect(verifier.resolve(signal)).rejects.toThrow("checksum_mismatch");
    await expect(bundled.validateSidecarArtifact(options)).rejects.toThrow("checksum_mismatch");
    expect(probes).toBe(1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
