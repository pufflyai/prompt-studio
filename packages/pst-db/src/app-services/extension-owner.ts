import { and, asc, eq, inArray, ne, type Placeholder, placeholder } from "drizzle-orm";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { project_extensions as instances, installed_extension_sources as sources } from "../db/schemas.sqlite";
import { parseProjectExtensionId, projectExtensionId } from "./instance-row";

export const extensionActiveOwnerQuery = (
  db: SqliteDbClient,
  projectId: string | Placeholder,
  extensionId: string | Placeholder,
) => {
  const matching = db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.extension_id, typeof extensionId === "string" ? canonicalExtensionId(extensionId) : extensionId));
  return db
    .select({ projectId: instances.project_id, installedExtensionId: instances.extension_ref })
    .from(instances)
    .where(
      and(eq(instances.project_id, projectId), eq(instances.enabled, true), inArray(instances.extension_ref, matching)),
    )
    .orderBy(asc(instances.extension_ref))
    .limit(2);
};

export const extensionInstanceOwnerQuery = (db: SqliteDbClient, id: string, projectId?: string) => {
  const key = parseProjectExtensionId(id);
  if (!key || (projectId !== undefined && key.projectId !== projectId)) return null;
  return db
    .select({ projectId: instances.project_id, extensionId: sources.extension_id })
    .from(instances)
    .innerJoin(sources, eq(instances.extension_ref, sources.id))
    .where(and(eq(instances.project_id, key.projectId), eq(instances.extension_ref, key.extensionRef)));
};

// Local source/instance IDs select a provider; only its canonical extension identity owns records.
export const createSqliteExtensionOwners = (db: SqliteDbClient) => {
  // Revision guards query live membership repeatedly during one catalog installation.
  const active = extensionActiveOwnerQuery(db, placeholder("projectId"), placeholder("extensionId")).prepare();
  return {
    resolveActive(projectId: string, extensionId: string) {
      const rows = active.all({ projectId, extensionId: canonicalExtensionId(extensionId) });
      if (rows.length > 1)
        throw Object.assign(new Error("Multiple enabled extension providers"), { code: "extension_identity_conflict" });
      const row = rows[0];
      return row
        ? {
            ...row,
            extensionId: canonicalExtensionId(extensionId),
            extensionInstanceId: projectExtensionId(row.projectId, row.installedExtensionId),
          }
        : null;
    },
    resolveInstance(id: string, projectId?: string) {
      const row = extensionInstanceOwnerQuery(db, id, projectId)?.get();
      return row ? { projectId: row.projectId, extensionId: canonicalExtensionId(row.extensionId) } : null;
    },
    hasOtherProvider(id: string) {
      const key = parseProjectExtensionId(id);
      const owner = extensionInstanceOwnerQuery(db, id)?.get();
      if (!key || !owner) throw new Error("Unknown extension instance");
      return !!db
        .select({ id: instances.extension_ref })
        .from(instances)
        .innerJoin(sources, eq(instances.extension_ref, sources.id))
        .where(
          and(
            eq(instances.project_id, key.projectId),
            eq(sources.extension_id, owner.extensionId),
            ne(instances.extension_ref, key.extensionRef),
          ),
        )
        .limit(1)
        .get();
    },
    resolveInstalled(id: string) {
      const row = db.select({ extensionId: sources.extension_id }).from(sources).where(eq(sources.id, id)).get();
      return row ? { extensionId: canonicalExtensionId(row.extensionId) } : null;
    },
  };
};
