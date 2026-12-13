import { join } from "node:path";
import { extensionReleaseTargets } from "./extension-release-targets";
import { versionScopedChangesets } from "./scoped-changesets";
import { stampChangelogs } from "./stamp-changelog-dates";

const root = process.cwd();
const ids = Bun.argv.slice(2);
if (!ids.length) throw new Error("Supply one or more full extension IDs, such as pstdio.skills.");
const targets = await extensionReleaseTargets(root, ids);
await versionScopedChangesets(root, new Set(targets.map(({ name }) => name)));
const versioned = (await extensionReleaseTargets(root, ids)).filter(
  ({ id, version }) => targets.find((target) => target.id === id)?.version !== version,
);
if (!versioned.length) throw new Error("The selected extensions have no pending changesets.");
await stampChangelogs(versioned.map(({ dir }) => join(dir, "CHANGELOG.md")));
for (const args of [
  ["install", "--lockfile-only", "--ignore-scripts"],
  ["run", "--cwd", "scripts", "release:lockfile:sync"],
  ["run", "--cwd", "scripts", "verify:lockfile"],
]) {
  const child = Bun.spawn([process.execPath, ...args], { cwd: root, stdout: "inherit", stderr: "inherit" });
  if ((await child.exited) !== 0) throw new Error(`bun ${args.join(" ")} failed.`);
}
for (const { id, version } of versioned) console.log(`${id}@${version}`);
