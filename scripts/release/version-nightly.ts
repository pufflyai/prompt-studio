import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { coreReleasePackages, versionScopedChangesets } from "./scoped-changesets";

// Changesets versions packages only when changesets are pending. Right after a stable
// release, or after refactors, none are, so this uncommitted patch changeset makes sure
// every nightly gets a version. The highest pending bump still wins in the fixed group.
const NIGHTLY_CHANGESET = `---
"pstdio": patch
---

Nightly build of main.
`;

// Versions the workspace at `root` as `<next version>-nightly.<datetime>`. The snapshot
// settings live in `.changeset/config.json`.
export const versionNightly = async (root: string) => {
  const note = join(root, ".changeset", "nightly-build.md");
  writeFileSync(note, NIGHTLY_CHANGESET, { flag: "wx" });
  try {
    await versionScopedChangesets(root, await coreReleasePackages(root), { snapshotArgs: ["--snapshot", "nightly"] });
  } finally {
    rmSync(note, { force: true });
  }
  const { version } = JSON.parse(readFileSync(join(root, "packages", "pstdio", "package.json"), "utf8")) as {
    version: string;
  };
  return version;
};

if (import.meta.main) {
  process.stdout.write(`${await versionNightly(process.cwd())}\n`);
}
