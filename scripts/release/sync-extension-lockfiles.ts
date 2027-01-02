import { copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { workspaceExtensions } from "pst-extensions/distribution";

const ROOT = path.resolve(import.meta.dir, "../..");

export const extensionDirs = () => workspaceExtensions(ROOT).map((entry) => entry.dir);

export const syncExtensionLockfile = (dir: string, root = ROOT) => {
  const temp = mkdtempSync(path.join(tmpdir(), "pstdio-extension-lockfile-"));
  try {
    copyFileSync(path.join(root, dir, "package.json"), path.join(temp, "package.json"));
    const patches = path.join(root, dir, "patches");
    if (existsSync(patches)) cpSync(patches, path.join(temp, "patches"), { recursive: true });
    // Starting from the existing lockfile keeps resolved versions until a dependency range changes.
    if (existsSync(path.join(root, dir, "bun.lock"))) {
      copyFileSync(path.join(root, dir, "bun.lock"), path.join(temp, "bun.lock"));
    }
    const result = Bun.spawnSync(["bun", "install", "--lockfile-only"], {
      cwd: temp,
      stdout: "inherit",
      stderr: "inherit",
    });
    if (result.exitCode !== 0) throw new Error(`Could not resolve the lockfile for ${dir}`);
    // Bun deliberately removes empty lockfiles for dependency-free extension packs.
    if (!existsSync(path.join(temp, "bun.lock"))) {
      const manifest = JSON.parse(readFileSync(path.join(temp, "package.json"), "utf8"));
      if (
        Object.keys(manifest.dependencies ?? {}).length ||
        Object.keys(manifest.devDependencies ?? {}).length ||
        Object.keys(manifest.optionalDependencies ?? {}).length ||
        Object.keys(manifest.peerDependencies ?? {}).length
      )
        throw new Error(`Bun did not produce the dependency lockfile for ${dir}`);
      rmSync(path.join(root, dir, "bun.lock"), { force: true });
      return;
    }
    const lock = readFileSync(path.join(temp, "bun.lock"), "utf8");
    const name = JSON.parse(readFileSync(path.join(temp, "package.json"), "utf8")).name;
    if (typeof name !== "string") throw new Error(`Missing package name for ${dir}`);
    // Bun keeps the old root name when only identity changes. Refresh that one
    // generated field without re-resolving dependencies or reformatting the graph.
    const rootName = /("workspaces"\s*:\s*\{\s*""\s*:\s*\{\s*"name"\s*:\s*)"(?:\\.|[^"\\])*"/;
    if (!rootName.test(lock)) throw new Error(`Unrecognized Bun root workspace metadata for ${dir}`);
    writeFileSync(
      path.join(root, dir, "bun.lock"),
      lock.replace(rootName, (_, prefix) => prefix + JSON.stringify(name)),
    );
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
};

if (import.meta.main) {
  for (const dir of extensionDirs()) {
    syncExtensionLockfile(dir);
    console.log(`Synced ${dir}/bun.lock`);
  }
}
