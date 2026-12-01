import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { extensionSourceRevision } from "./extension-source-revision";

test("stable release tags match the built commit and nightly versions keep the source commit", () => {
  const root = mkdtempSync(join(tmpdir(), "catalog-build-"));
  const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    git("commit", "--allow-empty", "-m", "stable");
    git("tag", "stable");
    const stable = git("rev-parse", "HEAD");
    expect(extensionSourceRevision(root, "stable").commit).toBe(stable);
    git("commit", "--allow-empty", "-m", "nightly version");
    expect(extensionSourceRevision(root, stable)).toEqual({ head: git("rev-parse", "HEAD"), commit: stable });
    expect(() => extensionSourceRevision(root, "stable")).toThrow("planned build commit");
  } finally { rmSync(root, { recursive: true, force: true }); }
});
