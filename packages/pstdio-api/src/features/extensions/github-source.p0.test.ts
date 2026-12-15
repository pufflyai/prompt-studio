import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspectGitHubSchema, installExtensionRequestSchema } from "pstdio-api-contracts";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { extensionSourceGit } from "pstdio-scripts/testing";
import { inspectTree, materializeTree } from "./github-source";

test("accepts only GitHub repository URLs, unambiguous relative paths and literal refs", () => {
  const url = "https://github.com/acme/demo";
  expect(inspectGitHubSchema.parse({ url: `${url}.git/`, path: "." }).url).toBe(url);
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
