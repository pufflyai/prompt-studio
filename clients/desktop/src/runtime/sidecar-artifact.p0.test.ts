import { afterEach, describe, expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSidecarVerification,
  DesktopSidecarError,
  resolveSidecarTarget,
  validateSidecarArtifact,
} from "./sidecar-artifact";

const roots: string[] = [];
const platform = process.platform === "win32" ? "win32" : "darwin";
const executable = platform === "win32" ? "pstdio.exe" : "pstdio";

const createArtifact = (
  overrides: Partial<Record<"platform" | "arch" | "version" | "checksum", string>> = {},
  content: string | Uint8Array = "compiled-runtime",
) => {
  const resourcesPath = mkdtempSync(join(tmpdir(), "pstdio-desktop-sidecar-"));
  roots.push(resourcesPath);
  const binDir = join(resourcesPath, "bin");
  const binaryPath = join(binDir, executable);
  mkdirSync(binDir, { recursive: true });
  writeFileSync(binaryPath, content);
  chmodSync(binaryPath, 0o755);
  writeFileSync(
    join(binDir, "pstdio.manifest.json"),
    JSON.stringify({
      schemaVersion: 1,
      platform: overrides.platform ?? platform,
      arch: overrides.arch ?? "x64",
      version: overrides.version ?? "0.25.2",
      checksum: overrides.checksum ?? createHash("sha256").update(content).digest("hex"),
      executable,
    }),
  );
  return { binaryPath, resourcesPath };
};

afterEach(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
  roots.length = 0;
});

describe("desktop sidecar artifact", () => {
  test("selects the single declared package for a supported platform and architecture", () => {
    expect(resolveSidecarTarget("darwin", "arm64")).toEqual({
      packageName: "cli-darwin-arm64",
      executable: "pstdio",
    });
    expect(resolveSidecarTarget("win32", "x64")).toEqual({
      packageName: "cli-win-x64",
      executable: "pstdio.exe",
    });
  });

  test("rejects a target outside the desktop release matrix", () => {
    expect(() => resolveSidecarTarget("linux", "arm64")).toThrow(
      expect.objectContaining({ code: "unsupported_target" }),
    );
  });

  test("accepts a matching executable, checksum, target, and reported version", async () => {
    const artifact = createArtifact();

    await expect(
      validateSidecarArtifact({
        resourcesPath: artifact.resourcesPath,
        platform,
        arch: "x64",
        appVersion: "0.25.2",
        readVersion: () => "0.25.2",
      }),
    ).resolves.toBe(artifact.binaryPath);
  });

  test("waits for the version check without blocking the caller", async () => {
    const artifact = createArtifact();
    const version = Promise.withResolvers<string>();
    const validation = validateSidecarArtifact({
      resourcesPath: artifact.resourcesPath,
      platform,
      arch: "x64",
      appVersion: "0.25.2",
      readVersion: () => version.promise,
    });
    let validated = false;
    const completion = Promise.resolve(validation).then((path) => {
      validated = true;
      return path;
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(validated).toBe(false);
    version.resolve("0.25.2");
    await expect(completion).resolves.toBe(artifact.binaryPath);
  });

  test("checks every byte across complete reads and a partial final read", async () => {
    const content = Uint8Array.from({ length: 3 * 1024 * 1024 + 17 }, (_, index) => index % 251);
    const artifact = createArtifact({}, content);
    const input = {
      resourcesPath: artifact.resourcesPath,
      platform,
      arch: "x64",
      appVersion: "0.25.2",
      readVersion: () => "0.25.2",
    } as const;
    await expect(validateSidecarArtifact(input)).resolves.toBe(artifact.binaryPath);

    content[content.length - 1]! ^= 1;
    writeFileSync(artifact.binaryPath, content);
    await expect(validateSidecarArtifact(input)).rejects.toThrow(
      expect.objectContaining({ code: "checksum_mismatch" }),
    );
  });

  test("cancels checksum verification before asking the binary for its version", async () => {
    const artifact = createArtifact({}, new Uint8Array(4 * 1024 * 1024));
    const controller = new AbortController();
    let versionRead = false;
    const validation = validateSidecarArtifact({
      resourcesPath: artifact.resourcesPath,
      platform,
      arch: "x64",
      appVersion: "0.25.2",
      signal: controller.signal,
      readVersion: () => {
        versionRead = true;
        return "0.25.2";
      },
    });
    setImmediate(() => controller.abort());
    await expect(validation).rejects.toThrow();
    expect(versionRead).toBe(false);
  });

  test.each([
    ["missing_sidecar", () => ({ resourcesPath: mkdtempSync(join(tmpdir(), "pstdio-empty-sidecar-")) })],
    ["target_mismatch", () => createArtifact({ arch: "arm64" })],
    ["checksum_mismatch", () => createArtifact({ checksum: "0".repeat(64) })],
    ["version_mismatch", () => createArtifact({ version: "0.25.1" })],
  ] as const)("fails before launch with %s", async (code, create) => {
    const artifact = create();
    roots.push(artifact.resourcesPath);

    try {
      await validateSidecarArtifact({
        resourcesPath: artifact.resourcesPath,
        platform,
        arch: "x64",
        appVersion: "0.25.2",
        readVersion: () => "0.25.2",
      });
      throw new Error("expected validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(DesktopSidecarError);
      expect((error as DesktopSidecarError).code).toBe(code);
    }
  });

  test("rejects a binary whose own version drifts from the application", async () => {
    const artifact = createArtifact();

    await expect(
      validateSidecarArtifact({
        resourcesPath: artifact.resourcesPath,
        platform,
        arch: "x64",
        appVersion: "0.25.2",
        readVersion: () => "0.25.1",
      }),
    ).rejects.toThrow(expect.objectContaining({ code: "version_mismatch" }));
  });
});

test("an early checksum never admits a replaced sidecar or carries over to a retry", async () => {
  const artifact = createArtifact();
  const version = () => "0.25.2";
  const input = {
    resourcesPath: artifact.resourcesPath,
    platform,
    arch: "x64",
    appVersion: version(),
    readVersion: version,
  } as const;
  const verification = createSidecarVerification(input);
  const signal = new AbortController().signal;
  await verification.prepare();
  writeFileSync(artifact.binaryPath, "modified-runtime");
  await expect(verification.resolve(signal)).rejects.toThrow(expect.objectContaining({ code: "checksum_mismatch" }));
  writeFileSync(artifact.binaryPath, "compiled-runtime");
  await expect(verification.resolve(signal)).resolves.toBe(artifact.binaryPath);
});

test("cancelled startup cannot launch a verified sidecar", async () => {
  const artifact = createArtifact();
  let executed = false;
  const verification = createSidecarVerification({
    resourcesPath: artifact.resourcesPath,
    platform,
    arch: "x64",
    appVersion: "0.25.2",
    readVersion: () => {
      executed = true;
      return "0.25.2";
    },
  });
  await verification.prepare();
  await expect(verification.resolve(AbortSignal.abort())).rejects.toThrow();
  expect(executed).toBe(false);
});

test.skipIf(process.platform === "win32")("a packaged pipe cannot stall verification or launch", async () => {
  const { binaryPath, resourcesPath } = createArtifact();
  rmSync(binaryPath);
  execFileSync("mkfifo", [binaryPath]);
  chmodSync(binaryPath, 0o755);
  const input = { resourcesPath, platform, arch: "x64", appVersion: "0.25.2" } as const;
  const verification = createSidecarVerification(input);
  await verification.prepare();
  const invalid = expect.objectContaining({ code: "invalid_permissions" });
  await expect(verification.resolve(new AbortController().signal)).rejects.toThrow(invalid);
  await expect(validateSidecarArtifact(input)).rejects.toThrow(invalid);
});
