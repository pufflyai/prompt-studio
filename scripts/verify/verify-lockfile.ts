import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { extensionDirs as workspaceExtensionDirs } from "../release/sync-extension-lockfiles";

const ROOT = path.resolve(import.meta.dir, "../..");
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"] as const;

type DependencyField = (typeof DEPENDENCY_FIELDS)[number];

interface PackageManifest {
  [key: string]: unknown;
}

interface LockfileWorkspace {
  [key: string]: unknown;
}

interface Lockfile {
  workspaces?: Record<string, LockfileWorkspace>;
}

const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8")) as PackageManifest;

const readLockfile = (dir = "") => {
  const source = readFileSync(path.join(ROOT, dir, "bun.lock"), "utf8");
  return JSON.parse(source.replace(/,\s*([}\]])/g, "$1")) as Lockfile;
};

const asStringRecord = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return value as Record<string, string>;
};

const compareDependencyField = (
  input: {
    dir: string;
    field: DependencyField;
    manifest: PackageManifest;
    workspace: LockfileWorkspace;
  },
  errors: string[],
) => {
  const manifestDeps = asStringRecord(input.manifest[input.field]);
  const lockDeps = asStringRecord(input.workspace[input.field]);
  const names = new Set([...Object.keys(manifestDeps), ...Object.keys(lockDeps)]);

  for (const name of names) {
    const manifestRange = manifestDeps[name];
    const lockRange = lockDeps[name];
    if (manifestRange !== lockRange) {
      errors.push(
        `${input.dir} ${input.field}.${name}: package.json has ${manifestRange ?? "<missing>"}, bun.lock has ${
          lockRange ?? "<missing>"
        }`,
      );
    }
  }
};

const main = () => {
  const lockfile = readLockfile();
  const errors: string[] = [];

  for (const [dir, workspace] of Object.entries(lockfile.workspaces ?? {})) {
    const manifestPath = path.join(ROOT, dir, "package.json");
    const manifest = readJson(manifestPath);

    for (const field of DEPENDENCY_FIELDS) {
      compareDependencyField({ dir: dir || ".", field, manifest, workspace }, errors);
    }
  }

  const extensionDirs = workspaceExtensionDirs();
  for (const dir of extensionDirs) {
    const manifest = readJson(path.join(ROOT, dir, "package.json"));
    if (!existsSync(path.join(ROOT, dir, "bun.lock"))) {
      if (DEPENDENCY_FIELDS.every((field) => Object.keys(asStringRecord(manifest[field])).length === 0)) continue;
      errors.push(`${dir}: missing bun.lock; run \`bun run --cwd scripts release:extension-lockfiles:sync\``);
      continue;
    }
    const workspace = readLockfile(dir).workspaces?.[""] ?? {};
    for (const field of DEPENDENCY_FIELDS) {
      compareDependencyField({ dir: `${dir}/bun.lock`, field, manifest, workspace }, errors);
    }
  }

  if (errors.length > 0) {
    console.error(`Lockfile workspace metadata drift (${errors.length}):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  console.log(
    `Lockfile workspace metadata OK across ${Object.keys(lockfile.workspaces ?? {}).length} workspaces and ${
      extensionDirs.length
    } extension lockfiles.`,
  );
};

main();
