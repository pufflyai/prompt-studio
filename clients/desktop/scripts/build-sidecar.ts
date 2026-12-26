import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { stageSidecar } from "../src/packaging/stage-sidecar";
import { resolveDesktopSigning } from "../src/release/release-config";
import { inspectSidecarArtifact, resolveSidecarTarget } from "../src/runtime/sidecar-artifact";

const parseFlag = (args: string[], name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const repoRoot = resolve(import.meta.dirname, "../../..");
const desktopRoot = join(repoRoot, "clients", "desktop");
const packageJson = JSON.parse(readFileSync(join(desktopRoot, "package.json"), "utf8")) as { version: string };
const args = process.argv.slice(2);
const platform = (parseFlag(args, "--platform") ?? process.platform) as NodeJS.Platform;
const arch = parseFlag(args, "--arch") ?? process.arch;

if (platform !== process.platform || arch !== process.arch) {
  throw new Error(
    `Desktop sidecars must be built on their native target; requested ${platform}-${arch} from ${process.platform}-${process.arch}.`,
  );
}

const target = resolveSidecarTarget(platform, arch);
const release = process.env.PSTDIO_DESKTOP_RELEASE === "1";
const signing = resolveDesktopSigning({ platform, release, env: process.env });
if (release && signing.osxSign?.identity === "-") throw new Error("Desktop releases require a signing identity.");
const build = spawnSync("bun", ["run", "--cwd", "scripts", "build:all"], {
  cwd: repoRoot,
  env: {
    ...process.env,
    PSTDIO_BUILD_PLATFORM_PKG: target.packageName,
    PSTDIO_BUILD_DESKTOP_RELEASE: release ? "1" : "0",
  },
  stdio: "inherit",
});
if (build.status !== 0) process.exit(build.status ?? 1);

const sourcePath = join(
  repoRoot,
  "packages",
  "pstdio",
  "dist",
  "platforms",
  target.packageName,
  "bin",
  target.executable,
);
const resourcesPath = join(desktopRoot, ".sidecar");
const staged = stageSidecar({
  sourcePath,
  resourcesPath,
  platform,
  arch,
  version: packageJson.version,
  macosSignIdentity: signing.osxSign?.identity,
});

const { manifestChecksum } = await inspectSidecarArtifact({
  resourcesPath,
  platform,
  arch,
  appVersion: packageJson.version,
});
process.stdout.write(`Desktop sidecar staged at ${staged.binaryPath}\n`);

if (args.includes("--bundle-main")) {
  // Windows signing changes the executable and its manifest after main has been bundled.
  const pin = signing.windowsSign ? null : manifestChecksum;
  const main = spawnSync(
    "bun",
    ["run", "build:main", "--", "--define", `__PSTDIO_SIDECAR_MANIFEST_SHA256__=${JSON.stringify(pin)}`],
    { cwd: desktopRoot, stdio: "inherit" },
  );
  if (main.status !== 0) process.exit(main.status ?? 1);
}
