import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

export const signMacOSSidecar = (binaryPath: string, identity: string) => {
  const result = spawnSync(
    "/usr/bin/codesign",
    [
      "--force",
      "--sign",
      identity,
      "--identifier",
      "studio.prompt.desktop.runtime",
      "--options",
      "runtime",
      "--timestamp",
      "--entitlements",
      resolve(import.meta.dirname, "../../assets/runtime.entitlements.plist"),
      binaryPath,
    ],
    { encoding: "utf8" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`Desktop runtime signing failed: ${result.stderr.trim()}`);
  // Test packages use an ad-hoc identity. Release packaging only accepts the desktop runtime identity.
  if (identity === "-") return;
  const verification = spawnSync(
    "/usr/bin/codesign",
    ["--verify", "--strict", '-R=anchor apple generic and identifier "studio.prompt.desktop.runtime"', binaryPath],
    { encoding: "utf8" },
  );
  if (verification.error) throw verification.error;
  if (verification.status !== 0) throw new Error(`Desktop runtime signature rejected: ${verification.stderr.trim()}`);
};
