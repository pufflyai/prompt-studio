import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Transaction } from "@electric-sql/pglite";

export type Roots = { original: string; restored: string };
type CoreFile = { storage_path: string; size_bytes: string; hash: string | null };

// The path recorded in the old home may still point to a live installation.
// Resolve it lexically and read only an ordinary file within the offline copy.
async function verifyFile(file: CoreFile, roots: Roots) {
  const key = relative(roots.original, file.storage_path);
  if (
    !isAbsolute(file.storage_path) ||
    !isAbsolute(roots.original) ||
    !isAbsolute(roots.restored) ||
    !key ||
    isAbsolute(key) ||
    key.split(sep).includes("..")
  )
    throw Error("File outside backup root");
  let path = roots.restored;
  for (const component of key.split(sep)) {
    if (!(await lstat(path)).isDirectory()) throw Error("Invalid storage directory");
    path = join(path, component);
  }
  const stat = await lstat(path);
  if (!stat.isFile() || String(stat.size) !== file.size_bytes || !file.hash) throw Error("Core file mismatch");
  const hash = createHash("sha256");
  for await (const part of createReadStream(path)) hash.update(part);
  if (hash.digest("hex") !== file.hash) throw Error("Core file mismatch");
}

export async function verifyCoreFiles(tx: Transaction, roots?: Roots) {
  await tx.exec("DECLARE core_files NO SCROLL CURSOR FOR SELECT storage_path,size_bytes::text,hash FROM files");
  for (;;) {
    const page = await tx.query<CoreFile>("FETCH 64 FROM core_files");
    if (!page.rows.length) break;
    if (!roots) throw Error("Missing offline file roots");
    for (const file of page.rows) await verifyFile(file, roots);
  }
  await tx.exec("CLOSE core_files");
}
