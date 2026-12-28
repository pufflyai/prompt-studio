import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { type BigIntStats, constants, existsSync, readFileSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { debianReceipt, debianResources, matchesDebianInstallation } from "./debian-sidecar";

export type DesktopSidecarErrorCode =
  | "checksum_mismatch"
  | "invalid_manifest"
  | "invalid_permissions"
  | "missing_sidecar"
  | "target_mismatch"
  | "unsupported_target"
  | "version_mismatch";

export class DesktopSidecarError extends Error {
  readonly code: DesktopSidecarErrorCode;

  constructor(code: DesktopSidecarErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "DesktopSidecarError";
    this.code = code;
  }
}

type DesktopSidecarTarget = {
  packageName: string;
  executable: "pstdio" | "pstdio.exe";
};

const sidecarTargets = new Map<string, DesktopSidecarTarget>([
  ["darwin-arm64", { packageName: "cli-darwin-arm64", executable: "pstdio" }],
  ["darwin-x64", { packageName: "cli-darwin-x64", executable: "pstdio" }],
  ["linux-x64", { packageName: "cli-linux-x64", executable: "pstdio" }],
  ["win32-x64", { packageName: "cli-win-x64", executable: "pstdio.exe" }],
]);

export const resolveSidecarTarget = (platform: NodeJS.Platform, arch: string) => {
  const target = sidecarTargets.get(`${platform}-${arch}`);
  if (target) return target;
  throw new DesktopSidecarError(
    "unsupported_target",
    `Prompt Studio Desktop does not package a runtime for ${platform}-${arch}.`,
  );
};

type SidecarManifest = {
  schemaVersion: 1;
  platform: NodeJS.Platform;
  arch: string;
  version: string;
  checksum: string;
  executable: string;
};

const parseManifest = (path: string) => {
  try {
    if (!statSync(path).isFile()) throw new Error("invalid file type");
    const bytes = readFileSync(path);
    const value = JSON.parse(bytes.toString("utf8")) as Partial<SidecarManifest>;
    if (
      value.schemaVersion !== 1 ||
      typeof value.platform !== "string" ||
      typeof value.arch !== "string" ||
      typeof value.version !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.checksum ?? "") ||
      typeof value.executable !== "string"
    ) {
      throw new Error("invalid fields");
    }
    return { manifest: value as SidecarManifest, bytes };
  } catch {
    throw new DesktopSidecarError(
      "invalid_manifest",
      "The packaged runtime manifest is invalid. Reinstall Prompt Studio Desktop.",
    );
  }
};

const executeFile = promisify(execFile);
const readBinaryVersion = async (path: string, signal?: AbortSignal) => {
  try {
    const { stdout } = await executeFile(path, ["--version"], { encoding: "utf8", windowsHide: true, signal });
    return stdout.trim();
  } catch {
    return null;
  }
};

const fileIdentity = (stat: BigIntStats) => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");

const requireRegularBinary = (stat: Pick<BigIntStats, "isFile">) => {
  if (!stat.isFile()) {
    throw new DesktopSidecarError("invalid_permissions", "The packaged runtime must be a regular file.");
  }
};

const readBinaryChecksum = async (path: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const hash = createHash("sha256");
  // An installer can replace the path between the check and open. A pipe must
  // never leave cancellation waiting for a writer, even during early verification.
  requireRegularBinary(statSync(path));
  const file = await open(path, process.platform === "win32" ? "r" : constants.O_RDONLY | constants.O_NONBLOCK);
  let pending: Promise<{ bytesRead: number }> | undefined;
  try {
    const stat = await file.stat({ bigint: true });
    requireRegularBinary(stat);
    const identity = fileIdentity(stat);
    // Queue exactly one read while hashing the previous chunk. Keep both buffers bounded.
    let current = Buffer.allocUnsafe(1024 * 1024);
    let next = Buffer.allocUnsafe(current.length);
    signal?.throwIfAborted();
    pending = file.read(current, 0, current.length, null);
    for (;;) {
      const { bytesRead } = await pending;
      signal?.throwIfAborted();
      if (bytesRead === 0) break;
      pending = file.read(next, 0, next.length, null);
      hash.update(current.subarray(0, bytesRead));
      [current, next] = [next, current];
    }
    if (identity !== fileIdentity(statSync(path, { bigint: true }))) {
      throw new DesktopSidecarError("checksum_mismatch", "The packaged runtime changed during verification.");
    }
    return { identity, digest: hash.digest("hex") };
  } finally {
    // Drain any outstanding read if hashing throws, preserving the original failure.
    await pending?.catch(() => undefined);
    await file.close();
  }
};

type ValidateSidecarArtifactInput = {
  resourcesPath: string;
  platform: NodeJS.Platform;
  arch: string;
  appVersion: string;
  signal?: AbortSignal;
  readVersion?: (path: string, signal?: AbortSignal) => string | null | Promise<string | null>;
};

// Set only by the package build after verifying the exact staged bytes and version.
// Development builds and packages signed after bundling use full verification.
declare const __PSTDIO_SIDECAR_MANIFEST_SHA256__: string | null;
const packagePin =
  typeof __PSTDIO_SIDECAR_MANIFEST_SHA256__ === "string" ? __PSTDIO_SIDECAR_MANIFEST_SHA256__ : undefined;

const isDebianInstall = (input: Pick<ValidateSidecarArtifactInput, "platform" | "resourcesPath">) =>
  process.platform === "linux" && input.platform === "linux" && input.resourcesPath === debianResources;

const prepareChecksum = async (input: ValidateSidecarArtifactInput, signal: AbortSignal) => {
  // Windows can report identical timestamps across same-size writes. Hash once at launch
  // instead of trusting an early digest that file metadata cannot invalidate.
  if (input.platform === "win32") return;
  // Check the installer receipt when launch is actually requested.
  if (packagePin && isDebianInstall(input) && existsSync(debianReceipt)) return;
  const { executable } = resolveSidecarTarget(input.platform, input.arch);
  const path = join(input.resourcesPath, "bin", executable);
  return readBinaryChecksum(path, signal);
};

export const createSidecarVerification = (input: Omit<ValidateSidecarArtifactInput, "signal">) => {
  const controller = new AbortController();
  let pending: ReturnType<typeof prepareChecksum> | undefined;
  return {
    prepare() {
      pending = prepareChecksum(input, controller.signal);
      // A warm attach may never need the binary. Report errors on actual launch.
      return pending.catch(() => undefined);
    },
    discard() {
      controller.abort();
      pending = undefined;
    },
    async resolve(signal: AbortSignal) {
      const current = pending;
      pending = undefined;
      if (!current) return (await validate({ ...input, signal }, Boolean(packagePin))).binaryPath;
      signal.throwIfAborted();
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      try {
        const prepared = await current.catch(() => undefined);
        signal.throwIfAborted();
        return (await validate({ ...input, signal }, Boolean(packagePin), prepared)).binaryPath;
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
  };
};

export const inspectSidecarArtifact = (input: ValidateSidecarArtifactInput) => validate(input);

export const validateSidecarArtifact = async (input: ValidateSidecarArtifactInput) =>
  (await inspectSidecarArtifact(input)).binaryPath;

const validate = async (
  input: ValidateSidecarArtifactInput,
  allowVerifiedInstall = false,
  prepared?: Awaited<ReturnType<typeof prepareChecksum>>,
) => {
  const target = resolveSidecarTarget(input.platform, input.arch);
  const binDir = join(input.resourcesPath, "bin");
  const binaryPath = join(binDir, target.executable);
  const manifestPath = join(binDir, "pstdio.manifest.json");
  if (!existsSync(binaryPath) || !existsSync(manifestPath)) {
    throw new DesktopSidecarError(
      "missing_sidecar",
      `The ${input.platform}-${input.arch} runtime is missing. Reinstall Prompt Studio Desktop.`,
    );
  }

  input.signal?.throwIfAborted();
  const { manifest, bytes } = parseManifest(manifestPath);
  if (
    manifest.platform !== input.platform ||
    manifest.arch !== input.arch ||
    manifest.executable !== target.executable
  ) {
    throw new DesktopSidecarError(
      "target_mismatch",
      `The packaged runtime targets ${manifest.platform}-${manifest.arch}, not ${input.platform}-${input.arch}.`,
    );
  }

  const binary = statSync(binaryPath);
  requireRegularBinary(binary);
  if (input.platform !== "win32" && (binary.mode & 0o111) === 0) {
    throw new DesktopSidecarError(
      "invalid_permissions",
      "The packaged runtime is not executable. Reinstall Prompt Studio Desktop.",
    );
  }

  const manifestChecksum = createHash("sha256").update(bytes).digest("hex");
  const artifact = { binaryPath, manifestChecksum };
  if (packagePin && packagePin !== manifestChecksum) {
    throw new DesktopSidecarError(
      "checksum_mismatch",
      "The packaged runtime manifest does not match this application. Reinstall Prompt Studio Desktop.",
    );
  }
  // The trusted build checked the reported version against this exact manifest and binary.
  if (manifest.version !== input.appVersion) {
    throw new DesktopSidecarError("version_mismatch", "The packaged runtime and desktop versions do not match.");
  }
  if (
    allowVerifiedInstall &&
    isDebianInstall(input) &&
    matchesDebianInstallation(manifest.checksum, manifestChecksum)
  ) {
    return artifact;
  }

  // Only the first launch may consume the early digest and only for the same unmodified file.
  const checksum =
    prepared && fileIdentity(statSync(binaryPath, { bigint: true })) === prepared.identity
      ? prepared.digest
      : (await readBinaryChecksum(binaryPath, input.signal)).digest;
  if (checksum !== manifest.checksum) {
    throw new DesktopSidecarError(
      "checksum_mismatch",
      "The packaged runtime failed its integrity check. Reinstall Prompt Studio Desktop.",
    );
  }

  if (allowVerifiedInstall) return artifact;
  const binaryVersion = await (input.readVersion ?? readBinaryVersion)(binaryPath, input.signal);
  if (binaryVersion !== input.appVersion) {
    throw new DesktopSidecarError(
      "version_mismatch",
      `Desktop ${input.appVersion} requires runtime ${input.appVersion}; found ${binaryVersion ?? "unreadable"}.`,
    );
  }

  return artifact;
};

export const packagedSidecarVerification = (appVersion: string) =>
  createSidecarVerification({
    resourcesPath: process.resourcesPath,
    platform: process.platform,
    arch: process.arch,
    appVersion,
  });
