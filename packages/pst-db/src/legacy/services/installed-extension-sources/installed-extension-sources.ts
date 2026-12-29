import { eq } from "drizzle-orm";
import {
  canonicalExtensionId,
  canonicalInstallName,
  historicalExtensionId,
  matchesExtensionInstallName,
} from "pst-api-contracts/extension-host";
import type { DbClient } from "../../../db/connection.pglite";
import { installed_extension_sources } from "../../../db/schemas.pg";
import { migrateExtensionIdentities } from "../extension-identity-migration";

type InstalledSourceRow = typeof installed_extension_sources.$inferSelect;
type InstalledSourceInsert = typeof installed_extension_sources.$inferInsert;

let lastTimestampMs = 0;
const nowTimestamp = () => {
  const nextTimestampMs = Math.max(Date.now(), lastTimestampMs + 1);
  lastTimestampMs = nextTimestampMs;
  return new Date(nextTimestampMs).toISOString();
};

type RegisterInput = Omit<InstalledSourceInsert, "id" | "created_at" | "updated_at" | "status"> & {
  status?: InstalledSourceRow["status"];
};

export const createInstalledExtensionSourcesDBService = (
  db: DbClient,
  onRenamed?: (change: { from: string; to: string }) => Promise<void>,
) => {
  const migrateIdentity = (extensionId: string) => migrateExtensionIdentities(db, { extensionId, onRenamed });

  const get = async (id: string) => {
    const [row] = await db.select().from(installed_extension_sources).where(eq(installed_extension_sources.id, id));
    return row ?? null;
  };

  const getBySourcePath = async (sourcePath: string) => {
    const [row] = await db
      .select()
      .from(installed_extension_sources)
      .where(eq(installed_extension_sources.source_path, sourcePath));
    return row ?? null;
  };

  const register = async (input: RegisterInput) => {
    await migrateIdentity(input.extension_id);
    const extension_id = canonicalExtensionId(input.extension_id);
    if (historicalExtensionId(extension_id) !== extension_id)
      input = {
        ...input,
        extension_id,
        install_name: matchesExtensionInstallName(
          { extensionId: extension_id, installName: canonicalInstallName(extension_id) },
          input.install_name,
        )
          ? canonicalInstallName(extension_id)
          : input.install_name,
        manifest_json:
          input.manifest_json &&
          typeof input.manifest_json.name === "string" &&
          matchesExtensionInstallName(
            { extensionId: extension_id, installName: canonicalInstallName(extension_id) },
            input.manifest_json.name,
          )
            ? { ...input.manifest_json, name: canonicalInstallName(input.extension_id) }
            : input.manifest_json,
      };
    const timestamp = nowTimestamp();
    const row: InstalledSourceInsert = {
      id: crypto.randomUUID(),
      status: "pending",
      ...input,
      created_at: timestamp,
      updated_at: timestamp,
    };
    await db.insert(installed_extension_sources).values(row);
    return row as InstalledSourceRow;
  };

  const remove = async (id: string) => {
    const deleted = await db
      .delete(installed_extension_sources)
      .where(eq(installed_extension_sources.id, id))
      .returning({ id: installed_extension_sources.id });
    return deleted.length > 0;
  };

  return {
    get,
    getBySourcePath,
    register,
    remove,
  };
};
