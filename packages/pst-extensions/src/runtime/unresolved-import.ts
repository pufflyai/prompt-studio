import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { type RevisionSnapshot, revisionSnapshotSource } from "./revision-snapshot-path";

// Explanations state what was checked on disk. Advice is given only where those facts settle the
// fix: a guess such as "add it to dependencies" misleads when the import is really a path alias.
const relativeSpecifier = /^\.{1,2}(?:[\\/]|$)/;
// Paths, protocols and aliases such as `@/x`, `#x` and `~/x` cannot name a package.
const packageSpecifier = /^(?:@[A-Za-z0-9][\w.-]*\/)?[A-Za-z0-9][\w.-]*(?:\/|$)/;
const declaringFields = ["dependencies", "peerDependencies", "optionalDependencies", "devDependencies"] as const;

type DeclaringField = (typeof declaringFields)[number];
type PackageManifest = { name?: unknown } & Partial<Record<DeclaringField, unknown>>;

// An unreadable manifest must not hide the build error being explained.
const readManifest = (dir: string): PackageManifest => {
  try {
    const parsed = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
};

const insidePath = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel) ? rel : undefined;
};

const lists = (manifest: PackageManifest, field: DeclaringField, name: string) => {
  const record = manifest[field];
  return typeof record === "object" && record !== null && Object.hasOwn(record, name);
};

const packageName = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

// A dependency is the nearest folder above the file whose package.json names it. Packages also
// ship nameless manifests such as `dist/esm/package.json` that only set the module type. Files
// outside node_modules are the extension's own, even shared sources outside its folder.
const importingDependency = (file: string, packageRoot: string) => {
  const rel = insidePath(packageRoot, file) ?? file;
  if (!rel.split(/[\\/]/).includes("node_modules")) return undefined;
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    const name = existsSync(join(dir, "package.json")) ? readManifest(dir).name : undefined;
    if (typeof name === "string" && name) return { dir, name };
    if (dirname(dir) === dir) return { dir: dirname(file), name: undefined };
  }
};

// Bun looks for a package in every node_modules folder above the importing file.
const installedManifest = (fromDir: string, name: string) => {
  for (let dir = fromDir; ; dir = dirname(dir)) {
    const path = join(dir, "node_modules", name, "package.json");
    if (existsSync(path)) return path;
    if (dirname(dir) === dir) return undefined;
  }
};

// Bun's own resolver, so the answer matches the bundle's: file extensions, index files, and a
// package's "main" and "exports". Bun downloads a package it cannot find in node_modules, so a
// package is only resolved where it is installed, and other specifiers are not resolved at all.
const resolvedFrom = (specifier: string, dir: string) => {
  const relativeImport = relativeSpecifier.test(specifier);
  if (!relativeImport && !(packageSpecifier.test(specifier) && installedManifest(dir, packageName(specifier))))
    return undefined;
  try {
    return Bun.resolveSync(specifier, dir);
  } catch {
    return undefined;
  }
};

export type UnresolvedImportCause =
  | { kind: "not-copied"; original: string }
  | { kind: "missing-file" }
  | { kind: "unresolvable"; name: string }
  | { kind: "not-installed"; name: string; declaredIn?: DeclaringField; neededBy?: string; outside?: true };

export interface UnresolvedImport {
  specifier: string;
  /** The file that contains the import. */
  file: string;
  /** The folder that was bundled: the host's prepared copy of the extension, or the extension itself. */
  packageRoot: string;
  /** Maps a path in a prepared copy back to where it was copied from. */
  sourceOf?: (copyPath: string) => string | undefined;
}

/** Undefined when the specifier cannot name a package, or names the extension itself. */
export const classifyUnresolvedImport = ({ specifier, file, packageRoot, sourceOf }: UnresolvedImport) => {
  // An import that resolves from the original folder but not from the copy names something lost
  // while preparing the copy. The copy is deleted after a failure, so this is the only moment the
  // difference can be seen. A change to the folder during preparation is reported by
  // prepareRevision instead, so a difference found here was not made by the author.
  const source = sourceOf?.(dirname(file));
  const original = source === undefined ? undefined : resolvedFrom(specifier, source);
  const copied = resolvedFrom(specifier, dirname(file));
  if (original && !copied) return { kind: "not-copied", original } as const;

  if (relativeSpecifier.test(specifier)) {
    // A file Bun finds but cannot bundle, such as one imported with a `?raw` query, is not missing.
    return copied ? undefined : ({ kind: "missing-file" } as const);
  }
  if (!packageSpecifier.test(specifier)) return undefined;
  const name = packageName(specifier);
  const dependency = importingDependency(file, packageRoot);
  if (dependency === undefined && readManifest(packageRoot).name === name) return undefined;
  if (installedManifest(dirname(file), name)) return { kind: "unresolvable", name } as const;
  if (dependency !== undefined)
    return { kind: "not-installed", name, neededBy: dependency.name ?? "a dependency" } as const;
  // Shared sources outside the extension folder find packages from their own folder.
  if (insidePath(packageRoot, file) === undefined) return { kind: "not-installed", name, outside: true } as const;
  const manifest = readManifest(packageRoot);
  const declaredIn = declaringFields.find((field) => lists(manifest, field, name));
  return { kind: "not-installed", name, declaredIn } as const;
};

const notInstalledText = ({
  name,
  declaredIn,
  neededBy,
  outside,
}: UnresolvedImportCause & { kind: "not-installed" }) => {
  if (neededBy) return `${neededBy} needs ${name}, which is not installed.`;
  if (outside)
    return `${name} is not installed in any node_modules folder above this file, which is outside the extension's folder.`;
  switch (declaredIn) {
    case "dependencies":
    case "peerDependencies":
      return `${name} is in package.json "${declaredIn}" but is not installed.`;
    case "optionalDependencies":
      return `${name} is in "optionalDependencies" and is not installed; optional packages are skipped on platforms they do not support.`;
    case "devDependencies":
      return `${name} is only in "devDependencies" and is not installed. Installs for use skip "devDependencies", so list it in "dependencies" if the extension needs it to run.`;
    default:
      return `no package named ${name} is installed or listed in package.json. If it is a package, add it to "dependencies"; if it is a path alias, check "paths" and "baseUrl" in tsconfig.json.`;
  }
};

const causeText = (cause: UnresolvedImportCause) => {
  switch (cause.kind) {
    case "not-copied":
      return `in the extension's folder it resolves to ${cause.original}, but Prompt Studio's prepared copy of the extension does not contain it. This is a Prompt Studio problem, not one in the extension; include this message when you report it.`;
    case "missing-file":
      return "the file does not exist.";
    case "unresolvable":
      return `${cause.name} is installed, but this path could not be resolved from it: it may not export this path.`;
    case "not-installed":
      return notInstalledText(cause);
  }
};
interface DescribedLog {
  key: string;
  text: string;
  at?: string;
  specifier?: string;
}

const describeBuildLog = (
  log: BuildMessage | ResolveMessage,
  packageRoot: string,
  sourceOf: UnresolvedImport["sourceOf"],
): DescribedLog => {
  const file = log.position?.file;
  if (!("specifier" in log) || !file) return { key: String(log), text: String(log) };
  const cause = classifyUnresolvedImport({ specifier: log.specifier, file, packageRoot, sourceOf });
  // Name importers by their place in the extension's own folders, never by the host's cache path.
  const place = insidePath(packageRoot, file)?.replaceAll("\\", "/") ?? sourceOf?.(file) ?? file;
  const at = `${place}:${log.position?.line}`;
  // Bun's own text advises `bun install`, which cannot help: the host installs dependencies itself.
  const text = cause ? causeText(cause) : "it could not be resolved.";
  // A missing package is one problem, whichever files or subpaths import it. A missing file, or a
  // path an installed package cannot provide, is one problem per import.
  const perPackage = cause?.kind === "not-installed" || cause?.kind === "not-copied";
  const key = perPackage ? text : `${at} ${log.specifier}`;
  return { key, text, at, specifier: log.specifier };
};

const groupBuildLogs = (described: DescribedLog[]) => {
  const groups = new Map<string, DescribedLog & { count: number }>();
  for (const entry of described) {
    const group = groups.get(entry.key);
    if (group) group.count++;
    else groups.set(entry.key, { ...entry, count: 1 });
  }
  return [...groups.values()].map(({ at, specifier, text, count }) => {
    if (!at) return text;
    const others = count > 1 ? ` (and ${count - 1} more)` : "";
    // Each explanation is a clause of one message, so its closing period gives way to the separator.
    return `${at} imports "${specifier}": ${text.replace(/\.$/, "")}${others}`;
  });
};

const canonical = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * Explains a failed bundle of a prepared copy in terms of the extension's own files. When the copy
 * cannot be inspected, Bun's own messages are kept rather than replaced by the inspection's error.
 */
export const describeBuildFailure = (
  entryPath: string,
  packagePath: string,
  logs: (BuildMessage | ResolveMessage)[],
  snapshot?: RevisionSnapshot,
) => {
  try {
    // Bun reports canonical file paths, such as /private/var for a macOS /var temporary folder.
    const packageRoot = canonical(packagePath);
    const copy = snapshot && { ...snapshot, root: canonical(snapshot.root) };
    const sourceOf = copy && ((path: string) => revisionSnapshotSource(copy, path));
    const entry = insidePath(packageRoot, canonical(entryPath));
    const details = groupBuildLogs(logs.map((log) => describeBuildLog(log, packageRoot, sourceOf)));
    return `Could not bundle ${entry?.replaceAll("\\", "/") ?? entryPath}: ${details.join("; ")}`;
  } catch {
    return `Could not bundle ${entryPath}: ${logs.map((log) => String(log)).join("; ")}`;
  }
};
