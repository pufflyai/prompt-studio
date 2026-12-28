import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { version } from "../package.json";
import { debianReceipt, debianResources, debianState, matchesDebianInstallation } from "../src/runtime/debian-sidecar";
import { inspectSidecarArtifact } from "../src/runtime/sidecar-artifact";

// Check the actual installed permissions after dpkg has unpacked and configured this release.
const bin = join(debianResources, "bin");
const manifest = join(bin, "pstdio.manifest.json");
for (const [path, mode] of [
  [bin, 0o755],
  [join(bin, "pstdio"), 0o755],
  [manifest, 0o644],
  [join(bin, "pstdio.sha256"), 0o644],
  [debianState, 0o755],
  [debianReceipt, 0o644],
] as const) {
  const metadata = lstatSync(path);
  if (metadata.uid !== 0 || metadata.isSymbolicLink() || (metadata.mode & 0o7777) !== mode) {
    throw new Error(`Unexpected installation ownership or permissions on ${path}`);
  }
}
const { manifestChecksum } = await inspectSidecarArtifact({
  resourcesPath: debianResources,
  platform: "linux",
  arch: process.arch,
  appVersion: version,
});
const { checksum } = JSON.parse(readFileSync(manifest, "utf8"));
// The production check traverses every parent directory up to / on both paths.
if (!matchesDebianInstallation(checksum, manifestChecksum)) {
  throw new Error("The Debian installer receipt is stale or its directory tree is unsafe.");
}
