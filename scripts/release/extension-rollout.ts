import { execFileSync } from "node:child_process";
import getReleasePlan from "@changesets/get-release-plan";
import { extensionReleaseTargets } from "./extension-release-targets";

type Target = { id: string; name: string; version: string; dir: string };

export const pendingExtensions = (targets: Target[], releases: { name: string; type: string }[]) => {
  const pending = new Set(releases.filter(({ type }) => type !== "none").map(({ name }) => name));
  return targets.filter(({ name }) => pending.has(name)).map(({ id }) => id);
};

export const bumpedExtensions = (targets: Target[], previous: (dir: string) => string | undefined) =>
  targets
    .filter(({ dir, version }) => {
      const before = previous(dir);
      return before && !version.includes("-") && Bun.semver.order(version, before) > 0;
    })
    .map(({ id }) => id);

if (import.meta.main) {
  const root = process.cwd();
  const targets = await extensionReleaseTargets(root);
  const [operation, base] = Bun.argv.slice(2);
  if (operation === "pending") {
    console.log(pendingExtensions(targets, (await getReleasePlan(root)).releases).join(" "));
  } else if (operation === "bumped" && base && /^[a-f0-9]{40}$/.test(base)) {
    const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
    const modified = new Set(git("diff", "--name-only", "--diff-filter=M", "--no-renames", base, "HEAD").split("\n"));
    console.log(
      bumpedExtensions(targets, (dir) => {
        const file = `${dir}/package.json`;
        if (modified.has(file)) return JSON.parse(git("show", `${base}:${file}`)).version;
      }).join(","),
    );
  } else throw new Error("Choose pending or bumped <previous main SHA>.");
}
