import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { zipSync } from "fflate";
import { usesShortManifest } from "pst-api-contracts/extension-host";
import { parseExtensionApiDeclaration } from "pst-api-contracts/extension-kernel";
import { extensionStorageDirectory } from "../artifacts/extension-storage-path";
import { createExtensionIgnoreMatcher } from "../authoring/extension-ignore";
import { MAX_EXTENSION_ICON_BYTES } from "../runtime/extension-icon";
import { readExtensionPack } from "../runtime/extension-pack";
import { manifestFields } from "../runtime/manifest-fields";
import { validateMetadata } from "../runtime/package-manifest";
import { extractFiles } from "./extract-files";
import { createPackageArchive } from "./package-archive";

export const packageSha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const MAX_EXTENSION_PACKAGE_BYTES = 64 * 1024 * 1024;
const segment = /^[a-z][a-z0-9-]*$/;
const numericIdentifier = "(?:0|[1-9]\\d*)";
const prereleaseIdentifier = `(?:${numericIdentifier}|\\d*[A-Za-z-][0-9A-Za-z-]*)`;
const packageVersion = new RegExp(
  `^${numericIdentifier}\\.${numericIdentifier}\\.${numericIdentifier}` +
    `(?:-${prereleaseIdentifier}(?:\\.${prereleaseIdentifier})*)?` +
    "(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$(?![\\s\\S])",
);
const safePath = (path: string) =>
  path.length > 0 &&
  !path.includes("\\") &&
  !path.includes(":") &&
  !path.split("/").some((part) => !part || part === "." || part === "..");

type PackagePurpose = "local" | "publish";

export const packageMetadata = (raw: Record<string, unknown>, purpose: PackagePurpose = "publish") => {
  const { name, publisher, version, main } = raw;
  const { engine, error, key, metadata } = manifestFields(raw);
  if (error) throw new Error(error);
  const terms = typeof engine === "string" ? parseExtensionApiDeclaration(engine) : null;
  if (usesShortManifest(raw)) {
    // Prompt Studio 0.53.0 selects by API range before downloading a manifest it cannot parse.
    if (purpose === "publish" && terms?.some((version) => Bun.semver.order(version, "0.6.8") < 0))
      throw new Error(
        "Publishing with engines.pst requires every range to start at ^0.6.8 or later. Use engines.pstdio for API 0.6.7.",
      );
    const diagnostics: Parameters<typeof validateMetadata>[0] = [];
    if (validateMetadata(diagnostics, "package.json", metadata, key, false) === null)
      throw new Error(diagnostics[0]?.message ?? "Invalid extension metadata");
  }
  if (
    typeof name !== "string" ||
    !segment.test(name) ||
    typeof publisher !== "string" ||
    !segment.test(publisher) ||
    typeof version !== "string" ||
    !packageVersion.test(version) ||
    typeof main !== "string" ||
    !safePath(main.replace(/^\.\//, "")) ||
    typeof engine !== "string" ||
    !terms
  ) {
    throw new Error("Invalid extension package identity, version, entry point or extension manifest");
  }
  const id = `${publisher}.${name}`;
  const extensionPack = readExtensionPack(raw.extensionPack, id);
  return {
    id,
    name,
    publisher,
    version,
    main,
    enginesPstdio: engine,
    ...(extensionPack ? { extensionPack } : {}),
  };
};

export const packageCatalogMetadata = (raw: Record<string, unknown>, manifest = packageMetadata(raw)) => ({
  displayName:
    typeof raw.displayName === "string" && raw.displayName.trim()
      ? raw.displayName.slice(0, 200)
      : manifest.name.slice(0, 200),
  description: typeof raw.description === "string" ? raw.description.slice(0, 4000) : "",
  icon:
    typeof raw.icon === "string" &&
    (/^[a-zA-Z][a-zA-Z0-9-]{0,100}$/.test(raw.icon) ||
      (raw.icon.startsWith("./") && raw.icon.endsWith(".svg") && safePath(raw.icon.slice(2))))
      ? raw.icon
      : null,
  extensionPack: manifest.extensionPack ?? null,
});

export const readExtensionPackage = async (bytes: Uint8Array, purpose: PackagePurpose = "local") => {
  if (bytes.byteLength > MAX_EXTENSION_PACKAGE_BYTES) throw new Error("Extension package is too large");
  const tar = gunzipSync(bytes, { maxOutputLength: 128 * 1024 * 1024 });
  const entries = await new Bun.Archive(tar).files();
  const files = new Map<string, File>();
  for (const [entry, file] of entries) {
    if (!safePath(entry)) throw new Error(`Unsafe extension package path: ${entry}`);
    files.set(entry, file);
  }
  const raw = JSON.parse((await files.get("package.json")?.text()) ?? "null");
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Package is missing package.json");
  const manifest = packageMetadata(raw, purpose);
  if (!files.has(manifest.main.replace(/^\.\//, ""))) throw new Error("Package is missing its entry point");
  if (typeof raw.icon === "string" && raw.icon.startsWith("./")) {
    const path = raw.icon.slice(2);
    if (!safePath(path) || !path.endsWith(".svg") || !files.has(path)) {
      throw new Error("Package is missing its declared SVG icon");
    }
    if (files.get(path)!.size > MAX_EXTENSION_ICON_BYTES) throw new Error("Extension SVG icon exceeds 256 KiB");
  }
  return { manifest, files };
};

export interface PackageIdentity {
  id: string;
  version: string;
  sha256: string;
}

export const unpackExtension = async (bytes: Uint8Array, target: string, expected?: PackageIdentity) => {
  if (expected && packageSha256(bytes) !== expected.sha256) throw new Error("Extension package SHA-256 mismatch");
  const contents = await readExtensionPackage(bytes);
  if (expected && (contents.manifest.id !== expected.id || contents.manifest.version !== expected.version)) {
    throw new Error("Extension package identity does not match its release");
  }
  // Writing only inspected regular files prevents archive links from escaping the staging directory.
  await extractFiles(target, contents.files);
  return contents.manifest;
};

const archiveExtension = async (root: string, raw: Record<string, unknown>, format: "publish" | "source" | "zip") => {
  const zip = format === "zip";
  const includes: string[] | null = format !== "source" && Array.isArray(raw.files) ? raw.files : null;
  const purpose = format === "publish" ? "publish" : "local";
  const manifest = packageMetadata(raw, purpose);
  const ignore = createExtensionIgnoreMatcher(root);
  const files: Record<string, Uint8Array> = {};
  const filename = `${extensionStorageDirectory(manifest.id)}-${manifest.version}.${zip ? "zip" : "tgz"}`;
  const isArchive = (path: string) => path.endsWith(".tgz") || (zip && path.split("/").at(-1) === filename);
  const visit = async (dir: string) => {
    for (const entry of (await readdir(join(root, dir), { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (entry.name === ".git" || entry.name === "node_modules" || isArchive(path) || ignore.ignores(path)) continue;
      if ((await lstat(join(root, path))).isSymbolicLink())
        throw new Error(`Package cannot include a symlink: ${path}`);
      if (entry.isDirectory()) await visit(path);
      else if (
        entry.isFile() &&
        (path === "package.json" ||
          !includes ||
          includes.some(
            (pattern) => path === pattern || path.startsWith(`${pattern}/`) || new Bun.Glob(pattern).match(path),
          ))
      ) {
        files[path] = new Uint8Array(await readFile(join(root, path)));
      }
    }
  };
  await visit("");
  const archive = await createPackageArchive(files);
  await readExtensionPackage(archive, purpose);
  const bytes = zip ? zipSync(files, { mtime: new Date(1980, 0, 1) }) : archive;
  if (bytes.byteLength > MAX_EXTENSION_PACKAGE_BYTES) throw new Error("Extension package is too large");
  return {
    bytes,
    manifest,
    sha256: packageSha256(bytes),
    filename,
  };
};

export const packExtension = async (root: string) => {
  const raw = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  return archiveExtension(root, raw, "publish");
};

export const packExtensionSource = async (root: string) => {
  const raw = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  return archiveExtension(root, raw, "source");
};

export const exportExtension = async (root: string) => {
  const raw = JSON.parse(await readFile(join(root, "package.json"), "utf8"));
  return archiveExtension(root, raw, "zip");
};
