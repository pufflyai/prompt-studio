import { afterEach, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  type BigIntStats,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { debianReceipt, debianResources, debianState, matchesDebianInstallation } from "../runtime/debian-sidecar";
import { createSidecarVerification } from "../runtime/sidecar-artifact";
import { writeCliInstallScripts } from "./cli-install-scripts";
import { stageSidecar } from "./stage-sidecar";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const fixture = () => {
  const root = mkdtempSync(join(tmpdir(), "deb-install-"));
  roots.push(root);
  const scripts = writeCliInstallScripts(join(root, "scripts"));
  const resourcesPath = join(root, "resources");
  const sourcePath = join(root, "fixture");
  const receipt = join(root, "state", "sidecar.verified");
  const command = join(root, "links", "pst");
  const stage = (version: string) => {
    writeFileSync(sourcePath, `#!/bin/sh\nexit 1\n# ${version}\n`);
    return stageSidecar({ sourcePath, resourcesPath, version, platform: "linux", arch: "x64" });
  };
  const run = (action: "configure" | "remove") => {
    const script = readFileSync(join(scripts, action === "configure" ? "postinst" : "postrm"), "utf8")
      .replaceAll("/usr/lib/prompt-studio/resources", resourcesPath)
      .replaceAll("/var/lib/prompt-studio", join(root, "state"))
      .replaceAll("/usr/bin/pst", command);
    return spawnSync("/bin/sh", ["-c", script, "--", action], { encoding: "utf8" });
  };
  return { root, resourcesPath, stage, run, receipt, command };
};

test.skipIf(process.platform !== "linux")(
  "Debian installs and replaces verified artifacts without running them",
  () => {
    const { stage, run, receipt, command } = fixture();
    stage("1.0.0");
    expect(run("configure").status).toBe(0);
    expect(existsSync(command)).toBe(true);
    const before = readFileSync(receipt, "utf8");
    stage("2.0.0");
    expect(run("configure").status).toBe(0);
    expect(readFileSync(receipt, "utf8")).not.toBe(before);
    expect(run("remove").status).toBe(0);
    expect(existsSync(receipt)).toBe(false);
    expect(existsSync(command)).toBe(false);
  },
);

for (const path of ["binaryPath", "manifestPath"] as const) {
  test.skipIf(process.platform !== "linux")(`Debian rejects modified ${path} before publishing the CLI`, () => {
    const { stage, run, receipt, command } = fixture();
    const files = stage("1.0.0");
    writeFileSync(files[path], "modified");
    expect(run("configure").status).not.toBe(0);
    expect(existsSync(command)).toBe(false);
    expect(existsSync(receipt)).toBe(false);
  });
}

test.skipIf(process.platform !== "linux")(
  "Only protected, unchanged Debian installations can reuse the receipt",
  () => {
    const { root, resourcesPath, stage, run, receipt } = fixture();
    // Build runners can let the entire group write newly created directories.
    const build = () => {
      const previous = process.umask(0o002);
      try {
        return stage("1.0.0");
      } finally {
        process.umask(previous);
      }
    };
    const { binaryPath, manifestPath } = build();
    expect(lstatSync(resourcesPath).mode & 0o777).toBe(0o755);
    expect(run("configure").status).toBe(0);
    const digest = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex");
    const bin = digest(binaryPath);
    const manifest = digest(manifestPath);
    const translate = (path: string) => {
      if (path.startsWith(debianResources)) return path.replace(debianResources, resourcesPath);
      if (path.startsWith(debianState)) return path.replace(debianState, join(root, "state"));
      return root;
    };
    type Metadata = Pick<BigIntStats, "mode" | "uid" | "mtimeNs" | "ctimeNs">;
    const accepts = (changed?: string, patch?: Partial<Metadata>) =>
      matchesDebianInstallation(bin, manifest, {
        // Keep the installer’s file identities and emulate root ownership before each tampering check.
        inspect: (path) => {
          const stat = lstatSync(translate(path), { bigint: true });
          stat.uid = 0n;
          if (path === changed) Object.assign(stat, patch);
          return stat;
        },
        read: (path) => readFileSync(translate(path), "utf8"),
      });
    expect(accepts()).toBe(true);
    for (const entry of [
      "/",
      "/usr/lib",
      debianResources,
      join(debianResources, "bin"),
      join(debianResources, "bin", "pstdio"),
      join(debianResources, "bin", "pstdio.manifest.json"),
      "/var/lib",
      debianState,
      debianReceipt,
    ]) {
      expect(accepts(entry, { uid: 1000n })).toBe(false);
      expect(accepts(entry, { mode: 0o120755n })).toBe(false);
      const mode = lstatSync(translate(entry), { bigint: true }).mode;
      expect(accepts(entry, { mode: mode | 0o020n })).toBe(false);
      expect(accepts(entry, { mode: mode | 0o002n })).toBe(false);
    }
    for (const file of ["pstdio", "pstdio.manifest.json"]) {
      const entry = join(debianResources, "bin", file);
      const stat = lstatSync(translate(entry), { bigint: true });
      expect(accepts(entry, { mtimeNs: stat.mtimeNs + 1n })).toBe(false);
      expect(accepts(entry, { ctimeNs: stat.ctimeNs + 1n })).toBe(false);
    }

    const original = readFileSync(receipt, "utf8");
    writeFileSync(receipt, original.replace(bin, "0".repeat(64)));
    expect(accepts()).toBe(false);
    writeFileSync(receipt, original.replace(manifest, "0".repeat(64)));
    expect(accepts()).toBe(false);
    writeFileSync(receipt, "");
    expect(accepts()).toBe(false);
    rmSync(receipt);
    expect(accepts()).toBe(false);
    writeFileSync(receipt, original, { mode: 0o644 });
    expect(accepts()).toBe(true);

    // A replacement with the same size, contents and restored mtime still invalidates the receipt.
    for (const path of [binaryPath, manifestPath]) {
      expect(run("configure").status).toBe(0);
      expect(accepts()).toBe(true);
      const metadata = lstatSync(path);
      const next = join(root, "next");
      writeFileSync(next, readFileSync(path), { mode: metadata.mode });
      utimesSync(next, metadata.atime, metadata.mtime);
      renameSync(next, path);
      expect(accepts()).toBe(false);
    }
  },
);

test.skipIf(process.platform !== "linux")(
  "A portable install always checks the executable despite a local receipt",
  async () => {
    const { resourcesPath, stage, run } = fixture();
    const { binaryPath } = stage("1.0.0");
    expect(run("configure").status).toBe(0);
    let probes = 0;
    const verification = createSidecarVerification({
      resourcesPath,
      platform: "linux",
      arch: "x64",
      appVersion: "1.0.0",
      readVersion: () => {
        probes++;
        return "1.0.0";
      },
    });
    const signal = new AbortController().signal;
    await verification.prepare();
    await expect(verification.resolve(signal)).resolves.toBe(binaryPath);
    expect(probes).toBe(1);
    writeFileSync(binaryPath, "changed");
    await expect(verification.resolve(signal)).rejects.toThrow("checksum_mismatch");
    expect(probes).toBe(1);
  },
);

test.skipIf(process.platform !== "linux")("An incomplete update cannot leave a previous receipt reusable", () => {
  const { stage, run, receipt, resourcesPath } = fixture();
  stage("1.0.0");
  expect(run("configure").status).toBe(0);
  expect(existsSync(receipt)).toBe(true);
  stage("1.0.1");
  rmSync(join(resourcesPath, "bin", "pstdio.sha256"));
  expect(run("configure").status).not.toBe(0);
  expect(existsSync(receipt)).toBe(false);
  stage("1.0.1");
  expect(run("configure").status).toBe(0);
  expect(existsSync(receipt)).toBe(true);
});

test.skipIf(process.platform !== "linux")(
  "A failed upgrade unlinks our command and preserves unrelated commands",
  () => {
    const { stage, run, command, receipt } = fixture();
    stage("1.0.0");
    expect(run("configure").status).toBe(0);
    expect(existsSync(command)).toBe(true);
    const { binaryPath } = stage("1.0.1");
    writeFileSync(binaryPath, "changed");
    expect(run("configure").status).not.toBe(0);
    expect(existsSync(receipt)).toBe(false);
    expect(existsSync(command)).toBe(false);
    symlinkSync("/bin/true", command);
    expect(run("configure").status).not.toBe(0);
    expect(readlinkSync(command)).toBe("/bin/true");
    stage("1.0.1");
    expect(run("configure").status).toBe(0);
    expect(readlinkSync(command)).toBe("/bin/true");
  },
);
