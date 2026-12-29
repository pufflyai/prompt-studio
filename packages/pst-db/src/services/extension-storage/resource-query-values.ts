import { and, eq, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../db/connection.pglite";
import { jsonRows } from "../../db/json-rows";
import { owners } from "../../db/schemas.pg";
import { binaryOrder } from "../../db/sqlite/dialect";
import { isSqlite } from "../../db/sqlite/driver";
import { jsonBatches } from "./json-batches";
import { recordIndexRows as indexes, saveRecordIndexRow } from "./record-index-rows";
import { encodeProjectionValue } from "./record-projection-codec";
import { storageOwnerKey } from "./storage-owner-key";

export const identityQueryKey = "@pstdio/identity-query-v1";
// Revisit missing metadata left by ordered identities allocated after the v1 backfill.
export const identityQueryVersion = "v2";
export const identityQueryMarker = `@pstdio/query-format/${JSON.stringify(["@core-identities", identityQueryVersion, "0"])}`;
type Transaction = Pick<DbClient, "execute" | "select" | "insert">;

export const writeResourceQueryValues = async (
  tx: Transaction,
  projectId: string,
  rows: { id: string; shorthand: string; aliases: string[] }[],
) => {
  // SQLite reads the authoritative number rows in its query transaction.
  if (isSqlite(tx)) return;
  for (const input of jsonBatches(
    rows.map(({ id, shorthand, aliases }) => ({
      id,
      fields: encodeProjectionValue({ [identityQueryKey]: { shorthand, aliases: [...new Set(aliases)].sort() } }),
    })),
  ))
    await tx.execute(sql`UPDATE records AS target SET query_values = target.query_values || input.fields
      FROM ${jsonRows(input, "input", "id text, fields jsonb")}
      WHERE target.revision IS NOT NULL AND NOT target.deleted AND target.owner_id = ${storageOwnerKey({ workbenchId: projectId, extensionId: "pstdio" })} AND target.record_id = input.id`);
};

/** Ordered number arbitration runs before the current record is published. Refresh only its touched identities afterward. */
export const refreshResourceQueryValues = async (tx: Transaction, owner: StorageOwner, ids: string[]) => {
  if (isSqlite(tx) || owner.extensionId !== "pstdio") return;
  for (let offset = 0; offset < ids.length; offset += 100) {
    const selected = ids.slice(offset, offset + 100);
    const result = await tx.execute<{ id: string; shorthand: string; aliases: string[] }>(sql`
      SELECT identity.resource_id AS id, identity.shorthand,
        coalesce((SELECT jsonb_agg(alias.shorthand ORDER BY alias.shorthand ${binaryOrder}) FROM resource_numbers alias
          WHERE alias.alias AND alias.project_id = identity.project_id AND alias.resource_id = identity.resource_id), '[]'::jsonb) AS aliases
      FROM resource_numbers identity
      WHERE identity.current AND identity.project_id = ${owner.workbenchId} AND identity.resource_id IN (${sql.join(
        selected.map((id) => sql`${id}`),
        sql`, `,
      )})`);
    await writeResourceQueryValues(tx, owner.workbenchId, result.rows);
  }
};

/** Upgrade local query metadata in bounded identity/alias pages, without loading core documents. */
export const prepareResourceQueryValues = async (tx: Transaction, owner: StorageOwner) => {
  const [core] = await tx
    .select({ id: owners.id })
    .from(owners)
    .where(eq(owners.id, storageOwnerKey({ ...owner, extensionId: "pstdio" })));
  if (!core) return;
  const where = and(
    eq(indexes.owner_id, storageOwnerKey({ ...owner, extensionId: "pstdio" })),
    eq(indexes.name, identityQueryMarker),
  );
  if ((await tx.select({ name: indexes.name }).from(indexes).where(where)).length) return;
  for (;;) {
    const result = await tx.execute<{ id: string; shorthand: string; aliases: string[] }>(sql`
      SELECT identity.resource_id AS id, identity.shorthand,
        coalesce((SELECT jsonb_agg(alias.shorthand ORDER BY alias.shorthand ${binaryOrder}) FROM resource_numbers alias
          WHERE alias.alias AND alias.project_id = identity.project_id AND alias.resource_id = identity.resource_id), '[]'::jsonb) AS aliases
      FROM resource_numbers identity INNER JOIN records source
        ON source.owner_id = ${storageOwnerKey({ ...owner, extensionId: "pstdio" })} AND source.record_id = identity.resource_id
      WHERE source.revision IS NOT NULL AND NOT source.deleted AND identity.current AND identity.project_id = ${owner.workbenchId} AND NOT source.query_values ? ${identityQueryKey}
      ORDER BY identity.resource_id ${binaryOrder} LIMIT 100`);
    if (!result.rows.length) break;
    await writeResourceQueryValues(tx, owner.workbenchId, result.rows);
  }
  await saveRecordIndexRow(tx, {
    owner_id: storageOwnerKey({ ...owner, extensionId: "pstdio" }),
    name: identityQueryMarker,
    database_name: "storage_format_identity_v1",
    definition: { name: identityQueryMarker, fields: { shorthand: { path: ["prefix"], type: "string" } } },
  });
};
