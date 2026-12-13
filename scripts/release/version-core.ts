import { join } from "node:path";
import { readWorkspacePackages } from "../ci/workspace-packages";
import { alignReleaseBaseline } from "./align-release-baseline";
import { coreReleasePackages, runVersionCommand, versionScopedChangesets } from "./scoped-changesets";
import { stampChangelogs } from "./stamp-changelog-dates";
import { nightlyChangeset } from "./version-nightly";

const root = process.cwd();
const [mode, ...extra] = Bun.argv.slice(2);
if (extra.length || (mode !== undefined && mode !== "--nightly")) throw new Error("Usage: release:version [--nightly]");
const packages = await coreReleasePackages(root);
const stableTag = process.env.PSTDIO_STABLE_TAG;
await versionScopedChangesets(root, packages, {
  ...(mode === "--nightly" ? nightlyChangeset : {}),
  prepare: () => {
    if (stableTag) return alignReleaseBaseline(root, stableTag);
  },
  finish: async (signal) => {
    const changelogs = readWorkspacePackages(root)
      .filter(({ name }) => packages.has(name))
      .map(({ dir }) => join(dir, "CHANGELOG.md"));
    await stampChangelogs(changelogs);
    for (const args of [
      ["run", "--cwd", "scripts", "release:platforms:sync"],
      ["install"],
      ["run", "--cwd", "scripts", "release:lockfile:sync"],
      ["run", "--cwd", "scripts", "verify:lockfile"],
    ]) {
      await runVersionCommand(root, args, signal);
    }
  },
});
if (mode === "--nightly") console.log((await Bun.file(join(root, "packages/pstdio/package.json")).json()).version);
