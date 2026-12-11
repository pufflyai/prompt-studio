import { and, eq } from "drizzle-orm";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { project_extensions as instances, installed_extension_sources as sources } from "../db/schemas.sqlite";
import { parseProjectExtensionId } from "./instance-row";

// Local source/instance IDs select a provider; only its canonical extension identity owns records.
export const createSqliteExtensionOwners = (db: SqliteDbClient) => ({
  resolveInstance(id: string, projectId?: string) {
    const key = parseProjectExtensionId(id);
    if (!key || (projectId !== undefined && key.projectId !== projectId)) return null;
    const row = db
      .select({ projectId: instances.project_id, extensionId: sources.extension_id })
      .from(instances)
      .innerJoin(sources, eq(instances.extension_ref, sources.id))
      .where(and(eq(instances.project_id, key.projectId), eq(instances.extension_ref, key.extensionRef)))
      .get();
    return row ? { projectId: row.projectId, extensionId: canonicalExtensionId(row.extensionId) } : null;
  },
  resolveInstalled(id: string) {
    const row = db.select({ extensionId: sources.extension_id }).from(sources).where(eq(sources.id, id)).get();
    return row ? { extensionId: canonicalExtensionId(row.extensionId) } : null;
  },
});
