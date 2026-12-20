import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { createExtensionIgnoreMatcher } from "./extension-ignore";

const visitSourceFiles = (sourcePath: string, visitFile: (path: string, rel: string) => void) => {
  const matcher = createExtensionIgnoreMatcher(sourcePath);

  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(dir, entry.name);
      const rel = relative(sourcePath, path);
      if (matcher.ignores(rel)) continue;

      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) visitFile(path, rel);
    }
  };

  visit(sourcePath);
};

export const hashExtensionSource = (sourcePath: string, readSource: (path: string) => Buffer = readFileSync) => {
  const hash = createHash("sha256");
  visitSourceFiles(sourcePath, (path, rel) => {
    const bytes = readSource(path);
    hash.update(`${rel}:${bytes.byteLength}\n`);
    hash.update(bytes);
  });
  return hash.digest("hex");
};

// Covers the same files as the source hash from their metadata alone. Any write, replacement,
// addition or removal changes it, and ctime cannot be restored, so an equal fingerprint
// means the source hash is unchanged without reading file contents.
export const fingerprintExtensionSource = (sourcePath: string) => {
  const hash = createHash("sha256");
  visitSourceFiles(sourcePath, (path, rel) => {
    const stats = statSync(path, { bigint: true });
    hash.update(`${rel}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}:${stats.ino}\n`);
  });
  return hash.digest("hex");
};
