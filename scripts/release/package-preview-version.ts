import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coreReleasePackages, versionScopedChangesets } from "./scoped-changesets";

const previewChangeset = `---
"@pstdio/sdk": patch
"@pstdio/ui": patch
---

Preview the public SDK and UI packages.
`;

export const versionPackagePreview = async (root: string) => {
  const note = join(root, ".changeset", "package-preview.md");
  writeFileSync(note, previewChangeset, { flag: "wx" });
  try {
    await versionScopedChangesets(root, await coreReleasePackages(root), [
      "--snapshot",
      "preview",
      "--snapshot-prerelease-template",
      "{tag}.sha-{commit}",
    ]);
  } finally {
    rmSync(note, { force: true });
  }
  const sdk = JSON.parse(readFileSync(join(root, "packages/sdk/package.json"), "utf8"));
  const ui = JSON.parse(readFileSync(join(root, "packages/ui/package.json"), "utf8"));
  if (sdk.version !== ui.version) throw new Error("SDK/UI preview versions differ");
  return sdk.version as string;
};

if (import.meta.main) console.log(await versionPackagePreview(process.cwd()));
