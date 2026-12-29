import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { deleteStorageDocuments } from "../legacy/db/delete-storage-documents";
import type { DbClient } from "./connection.pglite";

// This retired host-owned format stored transcripts in CRDT documents. Current device logs
// and local conversation files have separate owners and must survive this cleanup.
export const legacyOwnerPrefix = '["pstdio.personal-history",';

export type DatabaseMaintenancePhase = "database_cleaning" | "database_compacting";

/** Records that space must be reclaimed at the next maintenance, before a change commits. */
export const invalidateMaintenance = async (path: string | null) => {
  if (path !== null && path !== ":memory:") await rm(join(path, ".pstdio-maintenance.json"), { force: true });
};

export const maintainDatabase = async (
  db: PGlite,
  storage: DbClient,
  path: string,
  fresh: boolean,
  onPhase: (phase: DatabaseMaintenancePhase) => void,
  /** Startup removed or rewrote data after the migrations, so the space must be reclaimed now. */
  changed = false,
) => {
  if (path === ":memory:") return;
  const marker = join(path, ".pstdio-maintenance.json");
  const { rows } = await db.query<{ migration: string; legacy: boolean }>(
    `SELECT
      (SELECT hash || ':' || created_at::text FROM drizzle.__drizzle_migrations ORDER BY created_at DESC LIMIT 1) AS migration,
      EXISTS (SELECT 1 FROM documents WHERE owner_id IN (SELECT id FROM owners WHERE starts_with(extension_id, $1))) AS legacy`,
    [legacyOwnerPrefix],
  );
  const expected = JSON.stringify({ version: 1, migration: rows[0].migration });
  const previous = await readFile(marker, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return undefined;
  });
  if (previous === expected && !rows[0].legacy && !changed) return;

  // Invalidate completion before deleting anything. A crash after deletion or migration
  // must still vacuum on the next start, even when no obsolete documents remain.
  await rm(marker, { force: true });
  if (rows[0].legacy) {
    onPhase("database_cleaning");
    await deleteStorageDocuments(
      storage,
      sql`owner_id IN (SELECT id FROM owners WHERE starts_with(extension_id, ${legacyOwnerPrefix}))`,
    );
  }

  // The migrator has committed and the runtime still owns the exclusive database lock.
  // FULL returns unused table/index/TOAST space to disk; a fresh image has none to reclaim.
  if (!fresh || rows[0].legacy || changed) {
    onPhase("database_compacting");
    try {
      const { rows: tables } = await db.query<{ name: string }>(
        "SELECT format('%I.%I',schemaname,tablename) AS name FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
      );
      // Only application relations hold retired user data. Rewriting the engine's
      // system catalogs adds startup cost without reclaiming that data.
      if (tables.length) await db.exec(`VACUUM (FULL, ANALYZE) ${tables.map(({ name }) => name).join(", ")}`);
    } catch (error) {
      // Space reclamation is optional. In particular, FULL needs temporary disk space;
      // its failure must not lock people out of an otherwise usable database.
      console.warn("Database space reclamation did not finish; it will retry on the next startup.", error);
      return;
    }
  }
  const temporary = `${marker}.tmp`;
  try {
    await writeFile(temporary, expected);
    await rename(temporary, marker);
  } finally {
    await rm(temporary, { force: true });
  }
};
