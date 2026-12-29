import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/pglite";
import {
  attachDatabaseAuthority,
  attachDocumentCollector,
  attachIndexNodeFiles,
  createIndexNodeFiles,
  createMemoryIndexNodeFiles,
  documentFilesFor,
  recoveryFilesFor,
} from "pst-db/migration";
import { pruneDocumentFiles } from "../../legacy/services/extension-storage/document-file-retention";
import { resolvePgliteOptions } from "../connection.pglite";
import { migratePglite } from "../migrate-pglite";
import { openPglite } from "../open-pglite";
import { engineFile, engineIdentity } from "../pglite-home-recovery";
import * as schema from "../schemas.pg";

/** Generated schema phase only: tests populate released inputs before explicit admission. */
export const createUnadmittedLegacyFixture = async (path = ":memory:") => {
  if (path !== ":memory:") await mkdir(path, { recursive: true });
  const pglite = await openPglite(path, await resolvePgliteOptions());
  await pglite.waitReady;
  const db = drizzle(pglite, { schema });
  try {
    await migratePglite(pglite, join(import.meta.dirname, "../../../drizzle-0.46"));
    attachDatabaseAuthority(db, path);
    documentFilesFor(db, path);
    recoveryFilesFor(db, path);
    attachDocumentCollector(db, (project, ids) => pruneDocumentFiles(db, project, ids));
    attachIndexNodeFiles(
      db,
      path === ":memory:" ? createMemoryIndexNodeFiles() : createIndexNodeFiles(`${path}-index-nodes`),
    );
    if (path !== ":memory:") await writeFile(join(path, engineFile), JSON.stringify(engineIdentity));
    return { db, pglite, path, close: () => pglite.close(), cleanupRetiredRows: async () => {} };
  } catch (error) {
    await pglite.close();
    throw error;
  }
};
