import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { createFileConnectionSecretStore, validSecretRef } from "../../features/extensions/connection-secret-store";

const stat = (path: string) =>
  lstat(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
    return undefined;
  });
const digest = (bytes: string | Buffer) => createHash("sha256").update(bytes).digest("hex");

// Keep credentials usable by the old release until the switch commits. The
// runtime migrates them only after the signed host can verify keychain readback.
export const verifyFileCredentials = async (sqlite: Database, home: string) => {
  const root = join(home, "storage");
  const folder = join(root, "extension-connection-secrets");
  const file = createFileConnectionSecretStore(root);
  const refs = sqlite.query<{ secret_ref: string }, []>("SELECT DISTINCT secret_ref FROM credentials");
  for (const { secret_ref: ref } of refs.iterate()) {
    if (!validSecretRef(ref)) throw new Error("Invalid legacy credential reference");
    for (const path of [root, folder]) {
      if (!(await stat(path))?.isDirectory()) throw new Error("Missing legacy credential directory");
    }
    const path = join(folder, `${ref}.secret`);
    const entry = await stat(path);
    if (!entry?.isFile() || entry.nlink !== 1) throw new Error("Invalid legacy credential file");
    const expected = digest(await readFile(path));
    const value = await file.get(ref);
    if (value === null || digest(value) !== expected) throw new Error("Unreadable legacy credential");
  }
};
