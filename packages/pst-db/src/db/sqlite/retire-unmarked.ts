import { Database } from "bun:sqlite";
import { lstatSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { getEmbeddedFiles } from "../migration-assets";
import { retiredHomePath } from "../pglite-current-home";
import { resolveExportWorker } from "../pglite-export-assets";
import { runExportWorker } from "../pglite-export-process";
import { flushDirectory } from "../pglite-home-recovery";
import { initialize } from "./schema";

export function retiredDirectory(path: string, name: unknown) {
  if (
    typeof name !== "string" ||
    !name.startsWith("pre-0.46-") ||
    !name.endsWith(`-${basename(path)}`) ||
    basename(name) !== name
  )
    throw Error("Invalid retirement receipt");
  const backups = join(dirname(path), "backups");
  const directory = join(backups, name);
  for (const entry of [backups, directory, join(directory, "export")])
    if (!lstatSync(entry).isDirectory()) throw Error("Unsafe database retirement directory");
  return directory;
}

// Pre-0.46 has its own export policy. Prepare everything while the original
// is still at its active path, then use the same verified two-rename switch.
export async function exportUnmarked(path: string, target: string) {
  const backup = retiredHomePath(path);
  const backups = dirname(backup);
  await mkdir(backups, { recursive: true, mode: 0o700 });
  if (!lstatSync(backups).isDirectory()) throw Error("Unsafe backup directory");
  await mkdir(backup, { mode: 0o700 });
  const worker = await resolveExportWorker(getEmbeddedFiles());
  try {
    await runExportWorker({
      entry: worker.entry,
      args: [path, join(backup, "export"), worker.assets ?? "", "verify-unmarked"],
    });
  } catch (cause) {
    throw Error("Cannot verify unmarked database. Preserve the home and check its engine marker.", { cause });
  } finally {
    await worker.dispose();
  }
  await flushDirectory(backup);
  await flushDirectory(backups);
  const db = new Database(target, { create: true, readwrite: true, strict: true });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA synchronous=FULL");
    initialize(db);
  } finally {
    db.close(true);
  }
  return basename(backup);
}
