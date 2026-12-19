import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { $ } from "bun";
import { cliPlatforms } from "./cli-platforms";

interface PublishedPackage {
  name: string;
  version: string;
  // Null when the package has never been published.
  npmVersions: string[] | null;
}

type ReleaseState = "missing" | "draft" | "published";

const git = (root: string, ...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();

const reviewedCommit = (root: string, sha: string) => {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Supply a full commit SHA from main.");
  git(root, "merge-base", "--is-ancestor", sha, "refs/remotes/origin/main");
  if (git(root, "rev-parse", `${sha}^{commit}`) !== sha) throw new Error("Expected a commit on main.");
};

// Rebuild from reviewed inputs, never from the contents of a mutable release branch.
// A repeat selection must reproduce the same commits, including their timestamps.
export const prepareCandidate = (root: string, base: string, fixes: string) => {
  reviewedCommit(root, base);
  git(root, "checkout", "--detach", base);
  const history = [base];
  const selected = fixes.trim() ? fixes.trim().split(/[\s,]+/) : [];
  for (const fix of selected) {
    reviewedCommit(root, fix);
    git(root, "merge-base", "--is-ancestor", base, fix);
    if (fix === base || git(root, "show", "-s", "--format=%P", fix).split(" ").length !== 1)
      throw new Error("Each release fix must be one later, non-merge commit on main.");
    execFileSync("git", ["cherry-pick", "-x", fix], {
      cwd: root,
      stdio: "pipe",
      env: {
        ...process.env,
        GIT_COMMITTER_NAME: "github-actions[bot]",
        GIT_COMMITTER_EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
        GIT_COMMITTER_DATE: git(root, "show", "-s", "--format=%cI", fix),
      },
    });
    history.push(git(root, "rev-parse", "HEAD"));
  }
  return { commit: history.at(-1)!, history, fixes: selected };
};

// Only append explicitly selected fixes. Both refs move together or neither does.
export const reserveCandidate = (
  root: string,
  version: string,
  candidate: ReturnType<typeof prepareCandidate>,
  attempt: string,
) => {
  const branch = `refs/heads/release/${version}`;
  const tag = `refs/tags/pstdio@${version}`;
  const remote = git(root, "ls-remote", "origin", branch, tag, `${tag}^{}`);
  const refs = new Map(
    remote.split("\n").map((line) => {
      const [sha, ref] = line.split("\t");
      return [ref, sha] as const;
    }),
  );
  const current = refs.get(branch);
  const previous = refs.get(tag);
  if (current !== (refs.get(`${tag}^{}`) ?? previous) || (current && !candidate.history.includes(current)))
    throw new Error("Release already reserved. Use its original source SHA and append to the existing fix list.");
  // The annotated tag identifies the producing plan even when a new run builds
  // the same SHA. A stale publish rerun must never mix two builds.
  git(
    root,
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "tag",
    "-f",
    "-a",
    `pstdio@${version}`,
    candidate.commit,
    "-m",
    `Release Packages ${attempt}`,
  );
  git(
    root,
    "push",
    "--atomic",
    `--force-with-lease=${branch}:${current ?? ""}`,
    `--force-with-lease=${tag}:${previous ?? ""}`,
    "origin",
    `${candidate.commit}:${branch}`,
    tag,
  );
  return git(root, "rev-parse", tag);
};

export const validatePublication = (packages: PublishedPackage[]) => {
  for (const pkg of packages) {
    if (pkg.npmVersions === null)
      throw new Error(
        `${pkg.name} is not on npm. Trusted publishing cannot create a package. Publish its first version by hand or make it private.`,
      );
    if (pkg.npmVersions.includes(pkg.version))
      throw new Error(
        `${pkg.name}@${pkg.version} is already published. Resume the original publish job with its verified artifacts.`,
      );
  }
};

const npmVersions = async (name: string) => {
  const child = Bun.spawn(["npm", "view", name, "versions", "--json"], { stdout: "pipe", stderr: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (exitCode !== 0) {
    if (stderr.includes("E404")) return null;
    throw new Error(`npm view ${name} failed: ${stderr.trim()}`);
  }
  const versions = JSON.parse(stdout) as string | string[];
  return Array.isArray(versions) ? versions : [versions];
};

// Public workspace packages and the CLI platform packages that pstdio pins exactly. The publish
// job publishes the platform packages first.
export const publishedPackages = async (fixed?: string[]) => {
  const root = (await Bun.file("package.json").json()) as { workspaces: string[] };
  const manifests: Array<{ name: string; version: string }> = [];
  for (const workspace of root.workspaces) {
    for await (const path of new Bun.Glob(`${workspace.replace(/\/$/, "")}/package.json`).scan(".")) {
      const manifest = (await Bun.file(path).json()) as { name?: string; version?: string; private?: boolean };
      if (manifest.private || !manifest.name || !manifest.version) continue;
      manifests.push({ name: manifest.name, version: manifest.version });
    }
  }
  const pstdio = (await Bun.file("packages/pstdio/package.json").json()) as {
    optionalDependencies: Record<string, string>;
  };
  for (const name of fixed ?? []) {
    if (name !== "@pstdio/desktop" && !manifests.some((pkg) => pkg.name === name))
      throw new Error(`The release candidate must keep ${name} public.`);
  }
  for (const { name } of cliPlatforms) {
    const version = pstdio.optionalDependencies[name];
    if (!version) throw new Error(`Missing CLI platform pin for ${name}.`);
    manifests.push({ name, version });
  }
  return Promise.all(
    manifests.map(async (manifest) => ({ ...manifest, npmVersions: await npmVersions(manifest.name) })),
  );
};

// Lightweight tags list the commit. Annotated tags also list the peeled commit as `<tag>^{}`.
export const readTagCommit = (tag: string) => {
  const result = Bun.spawnSync(["git", "ls-remote", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`]);
  if (result.exitCode !== 0) throw new Error(`git ls-remote failed: ${result.stderr.toString().trim()}`);
  const refs = new Map(
    result.stdout
      .toString()
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => [line.split("\t")[1], line.split("\t")[0]]),
  );
  return refs.get(`refs/tags/${tag}^{}`) ?? refs.get(`refs/tags/${tag}`) ?? null;
};

export const readPatchBaseTag = (commit: string) => {
  const result = Bun.spawnSync(["git", "show", "-s", "--format=%B", commit]);
  if (result.exitCode !== 0) throw new Error(result.stderr.toString().trim());
  return /^Patch-Base: (pstdio@\d+\.\d+\.\d+)$/m.exec(result.stdout.toString())?.[1] ?? null;
};

export const readReleaseState = async (tag: string): Promise<ReleaseState> => {
  const result = await $`gh release view ${tag} --json isDraft --jq .isDraft`.quiet().nothrow();
  if (result.exitCode === 0) return result.text().trim() === "true" ? "draft" : "published";
  if (result.stderr.toString().includes("release not found")) return "missing";
  throw new Error(`gh release view ${tag} failed: ${result.stderr.toString().trim()}`);
};

export const writeOutputs = (outputs: Record<string, string>) => {
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join("\n")}\n`);
};

if (import.meta.main) {
  const root = process.cwd();
  const base = process.env.STABLE_SOURCE_SHA ?? "";
  const fixes = process.env.STABLE_FIX_SHAS ?? "";
  const candidate = prepareCandidate(root, base, fixes);
  const { version } = JSON.parse(git(root, "show", `${base}:packages/pstdio/package.json`)) as { version: string };
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("Select a versioned stable commit.");
  const tag = `pstdio@${version}`;
  const previousTag = (await $`gh release view --json tagName --jq .tagName`.text()).trim();
  if (!/^pstdio@\d+\.\d+\.\d+$/.test(previousTag) || Bun.semver.order(version, previousTag.slice(7)) <= 0)
    throw new Error(`Select a version newer than ${previousTag}.`);
  if ((await readReleaseState(tag)) === "published") throw new Error(`${tag} already shipped.`);
  // A fix cannot hide a package that already shipped by making it private
  // or removing its entry from the fixed group.
  const { fixed } = JSON.parse(git(root, "show", `${base}:.changeset/config.json`)) as { fixed: string[][] };
  const packages = await publishedPackages(fixed.flat());
  if (
    !packages.some((pkg) => pkg.name === "pstdio") ||
    packages.some((pkg) => pkg.version !== version) ||
    (await Bun.file("clients/desktop/package.json").json()).version !== version
  )
    throw new Error("All fixed packages and CLI platforms must keep the original candidate version.");
  validatePublication(packages);
  const reservation = reserveCandidate(
    root,
    version,
    candidate,
    `${process.env.GITHUB_RUN_ID}/${process.env.GITHUB_RUN_ATTEMPT}`,
  );
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      [
        `## Stable candidate ${version}`,
        `- Original main commit ${base}`,
        `- Selected fixes ${candidate.fixes.join(", ") || "none"}`,
        `- Build commit ${candidate.commit}`,
        `- Upgrade from ${previousTag}`,
        "",
      ].join("\n"),
    );
  }
  writeOutputs({ release: "true", version, tag, commit: candidate.commit, reservation, previous_tag: previousTag });
}
