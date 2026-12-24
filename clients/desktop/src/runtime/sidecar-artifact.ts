import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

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
    const value = JSON.parse(readFileSync(path, "utf8")) as Partial<SidecarManifest>;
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
    return value as SidecarManifest;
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

const readBinaryChecksum = async (path: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const hash = createHash("sha256");
  const file = await open(path, "r");
  try {
    // Native Electron buffer allocation is expensive; reuse one bounded buffer for the whole binary.
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    while (true) {
      signal?.throwIfAborted();
      const { bytesRead } = await file.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      hash.update(buffer.subarray(0, bytesRead));
    }
    signal?.throwIfAborted();
    return hash.digest("hex");
  } finally {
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

// Read the binary alongside Electron initialization. Only the first launch can
// consume this digest and only for the same unmodified file. Discovery still
// decides whether to launch and no executable runs before verification.
const fileIdentity = (path: string) => {
  const stat = statSync(path, { bigint: true });
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
};

const prepareChecksum = async (input: ValidateSidecarArtifactInput, signal: AbortSignal) => {
  const { executable } = resolveSidecarTarget(input.platform, input.arch);
  const path = join(input.resourcesPath, "bin", executable);
  const identity = fileIdentity(path);
  return { identity, digest: await readBinaryChecksum(path, signal) };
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
      if (!current) return validateSidecarArtifact({ ...input, signal });
      signal.throwIfAborted();
      const cancel = () => controller.abort();
      signal.addEventListener("abort", cancel, { once: true });
      try {
        const prepared = await current.catch(() => undefined);
        signal.throwIfAborted();
        return await validate({ ...input, signal }, prepared);
      } finally {
        signal.removeEventListener("abort", cancel);
      }
    },
  };
};

export const validateSidecarArtifact = (input: ValidateSidecarArtifactInput) => validate(input);

const validate = async (
  input: ValidateSidecarArtifactInput,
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

  const manifest = parseManifest(manifestPath);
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

  if (input.platform !== "win32" && (statSync(binaryPath).mode & 0o111) === 0) {
    throw new DesktopSidecarError(
      "invalid_permissions",
      "The packaged runtime is not executable. Reinstall Prompt Studio Desktop.",
    );
  }

  const checksum =
    prepared && fileIdentity(binaryPath) === prepared.identity
      ? prepared.digest
      : await readBinaryChecksum(binaryPath, input.signal);
  if (checksum !== manifest.checksum) {
    throw new DesktopSidecarError(
      "checksum_mismatch",
      "The packaged runtime failed its integrity check. Reinstall Prompt Studio Desktop.",
    );
  }

  const binaryVersion = await (input.readVersion ?? readBinaryVersion)(binaryPath, input.signal);
  if (manifest.version !== input.appVersion || binaryVersion !== input.appVersion) {
    throw new DesktopSidecarError(
      "version_mismatch",
      `Desktop ${input.appVersion} requires runtime ${input.appVersion}; found ${binaryVersion ?? "unreadable"}.`,
    );
  }

  return binaryPath;
};

export const packagedSidecarVerification = (appVersion: string) =>
  createSidecarVerification({
    resourcesPath: process.resourcesPath,
    platform: process.platform,
    arch: process.arch,
    appVersion,
  });
