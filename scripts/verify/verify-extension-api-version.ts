// The SDK preview can move ahead of the installed catalog. Before cutover,
// all source tools must still load on the same host as the release bundles.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { supportsExtensionApiVersion } from "pst-api-contracts/extension-kernel";
import { manifestFields } from "pst-extensions/distribution";

import { releaseExtensionApi } from "../release/extension-runtime-hosts";

const ROOT = path.resolve(import.meta.dir, "../..");

export interface ExtensionManifest {
  /** Path relative to the repo root, used in the error message. */
  file: string;
  enginesPstdio: string;
}

/** Tracked files only, so gitignored scratch folders from test runs are never picked up. */
export const listTrackedManifestFiles = (root: string) => {
  const result = spawnSync("git", ["ls-files", "*package.json"], { cwd: root, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ls-files failed: ${result.stderr.trim()}`);

  return result.stdout.split("\n").filter(Boolean);
};

export const readExtensionManifests = (root: string, files: string[]) => {
  const manifests: ExtensionManifest[] = [];

  for (const file of files) {
    let manifest: { engines?: Record<string, string> };
    try {
      manifest = JSON.parse(readFileSync(path.join(root, file), "utf8"));
    } catch {
      continue;
    }

    const { engine: enginesPstdio, error } = manifestFields(manifest);
    if (error) throw new Error(`${file}: ${error}`);
    if (enginesPstdio === undefined) continue;
    if (typeof enginesPstdio !== "string") throw new Error(`${file}: Expected an extension API range.`);

    manifests.push({ file, enginesPstdio });
  }

  return manifests;
};

export const checkExtensionApiVersions = (
  manifests: ExtensionManifest[],
  hostVersion: string = releaseExtensionApi.apiVersion,
) =>
  manifests
    .filter((manifest) => !supportsExtensionApiVersion(manifest.enginesPstdio, hostVersion))
    .map(
      (manifest) =>
        `${manifest.file}: the extension API range is "${manifest.enginesPstdio}" but must include "${hostVersion}" using caret ranges separated by "||", such as "^${hostVersion}"`,
    );

const main = () => {
  const manifests = readExtensionManifests(ROOT, listTrackedManifestFiles(ROOT));
  if (manifests.length === 0) throw new Error("No extension manifests found — the scan is looking in the wrong place");

  const errors = checkExtensionApiVersions(manifests);
  if (errors.length > 0) {
    console.error(`Extension API version violations (${errors.length}):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  console.log(`Extension API version OK: ${manifests.length} manifests accept ${releaseExtensionApi.apiVersion}.`);
};

if (import.meta.main) main();
