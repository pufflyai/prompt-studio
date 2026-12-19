import { expect, test } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { candidateExtensionApiFile, extensionApiSourceAt } from "./extension-api-source";

test("release tags and upgrade candidates use the API declaration from their own checkout", () => {
  const root = mkdtempSync(join(tmpdir(), "api-layout-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    expect(extensionApiSourceAt(root, "missing")).toBeNull();
    expect(() => candidateExtensionApiFile(root)).toThrow("Missing extension API declaration");
    for (const name of ["pstdio", "pst"]) {
      const file = join(root, `packages/${name}-api-contracts/src/extension-kernel/types/extension.ts`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, name);
      git("add", "packages");
      // A Git tree exercises the same lookup as a tag without requiring a configured commit author.
      const tree = git("write-tree");
      expect(extensionApiSourceAt(root, tree)).toBe(name);
      expect(candidateExtensionApiFile(root)).toBe(file);
    }
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
