import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { resolveSidecarTarget } from "../runtime/sidecar-artifact";
import { signMacOSSidecar } from "./sign-macos-sidecar";

type StageSidecarInput = {
  sourcePath: string;
  resourcesPath: string;
  platform: NodeJS.Platform;
  arch: string;
  version: string;
  macosSignIdentity?: string;
};

export const stageSidecar = (input: StageSidecarInput) => {
  if (!existsSync(input.sourcePath)) {
    throw new Error(`Compiled desktop runtime is missing: ${input.sourcePath}`);
  }

  const target = resolveSidecarTarget(input.platform, input.arch);
  const binDir = join(input.resourcesPath, "bin");
  const binaryPath = join(binDir, target.executable);
  const manifestPath = join(binDir, "pstdio.manifest.json");
  rmSync(input.resourcesPath, { recursive: true, force: true });
  mkdirSync(binDir, { recursive: true });
  copyFileSync(input.sourcePath, binaryPath);
  if (input.platform !== "win32") {
    chmodSync(binaryPath, 0o755);
    // The runtime puts this folder first on its PATH, so its agents can run `pst` without the Terminal command.
    symlinkSync(target.executable, join(binDir, "pst"));
  }

  // The manifest must describe the final signed bytes sealed inside the application.
  if (input.platform === "darwin" && input.macosSignIdentity) {
    signMacOSSidecar(binaryPath, input.macosSignIdentity);
  }

  const checksum = createHash("sha256").update(readFileSync(binaryPath)).digest("hex");
  writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        platform: input.platform,
        arch: input.arch,
        version: input.version,
        checksum,
        executable: target.executable,
      },
      null,
      2,
    )}\n`,
  );

  if (input.platform === "linux") {
    const manifestChecksum = createHash("sha256").update(readFileSync(manifestPath)).digest("hex");
    const checksums = join(binDir, "pstdio.sha256");
    writeFileSync(checksums, `${checksum}  pstdio\n${manifestChecksum}  pstdio.manifest.json\n`);
    // The receipt also requires the parent of bin to be protected, even with a group-writable build umask.
    chmodSync(input.resourcesPath, 0o755);
    chmodSync(binDir, 0o755);
    chmodSync(manifestPath, 0o644);
    chmodSync(checksums, 0o644);
  }

  return { binaryPath, manifestPath };
};
