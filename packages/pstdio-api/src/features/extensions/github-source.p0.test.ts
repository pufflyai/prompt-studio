import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectGitHubSchema, installExtensionRequestSchema } from "pstdio-api-contracts";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { extensionSourceGit, extensionSourceGitEnvironment } from "pstdio-scripts/testing";
import { parseExtensionSourceRef } from "../../services/extension-source-ref";
import { gitBytes } from "./github-git";
import { inspectTree, materializeTree } from "./github-source";

test("accepts only GitHub repository URLs, unambiguous relative paths and literal refs", () => {
  const url = "https://github.com/acme/demo";
  expect(inspectGitHubSchema.parse({ url: `${url}.git/`, path: "." }).url).toBe(url);
  const github = inspectGitHubSchema.parse({ url: "HTTPS://GITHUB.COM/Acme/Demo.git" });
  expect(parseExtensionSourceRef(`${github.url}@${"a".repeat(40)}#.`)?.url).toBe("https://github.com/Acme/Demo");
  for (const invalid of [
    "https://github.com/acme/...git",
    "http://github.com/acme/demo",
    `${url}/tree/main`,
    "https://user@github.com/org/repo",
    "https://github.com.example.com/a/b",
    `${url}?token=x`,
    `${url}/../repo`,
  ])
    expect(inspectGitHubSchema.safeParse({ url: invalid }).success).toBe(false);
  const source = { url, kind: "github", path: ".", expectedId: "acme.demo", commit: "a".repeat(40) };
  expect(installExtensionRequestSchema.safeParse({ source }).success).toBe(false);
  expect(
    installExtensionRequestSchema.safeParse({ source: { ...source, commit: "main", trustSource: true } }).success,
  ).toBe(false);
  expect(installExtensionRequestSchema.safeParse({ source: { ...source, trustSource: true } }).success).toBe(true);
  for (const path of ["../tool", "/a", "x\\y", "a/.git", "a#b", "C:/demo", "a//b"])
    expect(inspectGitHubSchema.safeParse({ url, path }).success).toBe(false);
  for (const value of ["--upload-pack", "refs/heads/*", "a..b", "foo:bar", "main^"])
    expect(inspectGitHubSchema.safeParse({ url, ref: { kind: "branch", value } }).success).toBe(false);
});

test("discovers root and nested packages without imports and extracts only the approved tree", async () => {
  const root = mkdtempSync(join(tmpdir(), "inspect-github-"));
  try {
    const repo = join(root, "repo");
    const git = (...args: string[]) =>
      extensionSourceGit(repo, ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
    for (const [path, name] of [
      [".", "root"],
      ["tools/notes", "notes"],
      ["node_modules/demo", "demo"],
    ]) {
      const dir = join(repo, path);
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
          name,
          publisher: "acme",
          dependencies: name === "root" ? { sibling: "workspace:*" } : {},
          version: "1.0.0",
          main: "./entry.ts",
          engines: { pstdio: `^${EXTENSION_API_VERSION}` },
        }),
      );
      writeFileSync(join(dir, "entry.ts"), "throw new Error('never import during inspection')");
    }
    git("init", "-b", "main");
    git("add", "-f", ".");
    git("commit", "-m", "fixture");
    const signal = AbortSignal.timeout(10000);
    const commit = git("rev-parse", "HEAD").trim();
    expect((await inspectTree(repo, commit, ".", signal)).map((x) => x.path)).toEqual(["."]);
    expect((await inspectTree(repo, commit, "tools/notes", signal)).map((x) => x.path)).toEqual(["tools/notes"]);
    const candidates = await inspectTree(repo, commit, undefined, signal);
    expect(candidates.map((x) => x.path)).toEqual([".", "tools/notes"]);
    expect(candidates[0].incompatibleReason).toContain("sibling");
    expect(candidates[1].incompatibleReason).toBeUndefined();
    const tree = (input: string) =>
      execFileSync("git", ["mktree"], {
        cwd: repo,
        input,
        env: extensionSourceGitEnvironment(),
        encoding: "utf8",
      }).trim();
    const blob = git("rev-parse", "HEAD:entry.ts");
    const linked = tree(`${git("ls-tree", "HEAD")}\n120000 blob ${blob}\tlink\n`);
    for (const folder of [undefined, "."])
      expect((await inspectTree(repo, linked, folder, signal))[0]?.incompatibleReason).toContain("link");
    const large = tree(Array.from({ length: 50001 }, (_, i) => `100644 blob ${blob}\tfile${i}\n`).join(""));
    const rootTree = tree(`${git("ls-tree", "HEAD")}\n040000 tree ${large}\tgenerated\n`);
    await expect(inspectTree(repo, rootTree, undefined, signal)).rejects.toMatchObject({ status: 413 });
    await expect(inspectTree(repo, rootTree, ".", signal)).rejects.toMatchObject({ status: 413 });
    expect((await inspectTree(repo, rootTree, "tools/notes", signal))[0]?.id).toBe("acme.notes");
    git("rm", "-r", "tools");
    git("commit", "-m", "move branch");
    const dest = join(root, "output");
    await materializeTree(repo, commit, "tools/notes", dest, signal);
    expect(existsSync(join(dest, "entry.ts"))).toBe(true);
    expect(existsSync(join(dest, "tools"))).toBe(false);
    expect(existsSync(join(dest, ".git"))).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("GitHub fetch rejects a repository above the on-disk limit before reading blobs", async () => {
  const root = mkdtempSync(join(tmpdir(), "github-limit-"));
  try {
    const pack = join(root, "objects", "pack");
    mkdirSync(pack, { recursive: true });
    const file = join(pack, "tmp_pack_test");
    writeFileSync(file, "");
    truncateSync(file, 129 * 1024 * 1024);
    await expect(gitBytes(root, AbortSignal.timeout(10000), ["fetch", "origin"])).rejects.toMatchObject({
      status: 413,
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("uses the host's configured Git credentials for GitHub inspection", async () => {
  const root = mkdtempSync(join(tmpdir(), "github-config-"));
  const previous = process.env.GIT_CONFIG_GLOBAL;
  try {
    const config = join(root, "host.config");
    writeFileSync(config, "[credential]\n helper = fixture-helper\n");
    process.env.GIT_CONFIG_GLOBAL = config;
    const helper = await gitBytes(root, AbortSignal.timeout(5000), [
      "config",
      "--global",
      "--get",
      "credential.helper",
    ]);
    expect(helper.toString().trim()).toBe("fixture-helper");
  } finally {
    if (previous === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = previous;
    rmSync(root, { recursive: true, force: true });
  }
});
