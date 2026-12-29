import { and, eq, or, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import { indexedRecordValue, typedFieldValue } from "pst-sync/records";
import { canonicalJson, type Json, type StorageRecordIndex } from "pst-sync-contracts";
import type { DbClient } from "../../db/connection.pglite";
import { jsonRows } from "../../db/json-rows";
import { records as current } from "../../db/schemas.pg";
import { binaryOrder, dialectExpression } from "../../db/sqlite/dialect";
import { recordIndexRows as indexes } from "./record-index-rows";
import { decodeProjectionValue, encodeProjectionValue, projectionKey } from "./record-projection-codec";
import type { StorageDiagnostics } from "./storage-diagnostics";
import { storageOwnerKey } from "./storage-owner-key";

const derivedDefinitions = (definitions: StorageRecordIndex[]) =>
  new Map(
    definitions.flatMap((index) => {
      const fields = Object.fromEntries(Object.entries(index.fields).filter(([, field]) => field.derive));
      return Object.keys(fields).length
        ? [
            [
              index.name,
              {
                name: index.name,
                prefix: index.prefix,
                ...(index.legacyRecordPrefix && { legacyRecordPrefix: index.legacyRecordPrefix }),
                fields,
              },
            ] as const,
          ]
        : [];
    }),
  );

export const derivedQueryChanges = (previous: StorageRecordIndex[], next: StorageRecordIndex[]) => {
  const before = derivedDefinitions(previous);
  const after = derivedDefinitions(next);
  const names = [...new Set([...before.keys(), ...after.keys()])].filter(
    (name) =>
      canonicalJson((before.get(name) ?? null) as unknown as Json) !==
      canonicalJson((after.get(name) ?? null) as unknown as Json),
  );
  const changed = new Set(names);
  return {
    names,
    definitions: next.filter((index) => changed.has(index.name)),
    prefixes: names.flatMap((name) =>
      [before.get(name), after.get(name)].flatMap((index) =>
        index ? [index.prefix, ...(index.legacyRecordPrefix ? [index.legacyRecordPrefix] : [])] : [],
      ),
    ),
  };
};

export const readDerivedQueryIndexes = async (tx: Pick<DbClient, "select">, owner: StorageOwner) => {
  const rows = await tx
    .select({ definition: indexes.definition })
    .from(indexes)
    .where(
      and(
        eq(indexes.owner_id, storageOwnerKey(owner)),
        dialectExpression(
          sql`jsonb_path_exists(${indexes.definition}, '$.fields.*.derive')`,
          sql`EXISTS (SELECT 1 FROM json_each(${indexes.definition},'$.fields') AS field WHERE json_type(field.value,'$.derive') IS NOT NULL)`,
        ),
      ),
    );
  return rows.map((row) => decodeProjectionValue(row.definition as unknown as Json) as unknown as StorageRecordIndex);
};

export const derivedQueryValues = (
  definitions: StorageRecordIndex[],
  record: { recordId: string; value: Json; deleted: boolean },
) => {
  const result: Record<string, Record<string, Json>> = {};
  if (record.deleted) return result;
  for (const index of definitions) {
    if (
      index.prefix !== undefined &&
      !record.recordId.startsWith(index.prefix) &&
      !(index.legacyRecordPrefix && record.recordId.startsWith(index.legacyRecordPrefix))
    )
      continue;
    const fields = Object.entries(index.fields).flatMap(([name, field]) => {
      if (!field.derive) return [];
      const value = typedFieldValue(indexedRecordValue(index, record), field, record.recordId);
      return value === undefined ? [] : [[name, value] as const];
    });
    if (fields.length)
      Object.defineProperty(result, index.name, { value: Object.fromEntries(fields), enumerable: true });
  }
  return result;
};

/** One-time index installation processes bounded canonical projection pages; view reads never rebuild these. */
export const rebuildDerivedQueryValues = async (
  tx: Pick<DbClient, "select" | "execute">,
  owner: StorageOwner,
  changes: ReturnType<typeof derivedQueryChanges>,
  diagnostics?: StorageDiagnostics,
) => {
  if (!changes.names.length) return;
  const scope = changes.prefixes.includes(undefined)
    ? undefined
    : or(...changes.prefixes.map((prefix) => sql`starts_with(${current.record_id}, ${prefix!})`));
  const removed = sql`ARRAY[${sql.join(
    changes.names.map((name) => sql`${projectionKey(name)}`),
    sql`, `,
  )}]::text[]`;
  let after: string | undefined;
  for (;;) {
    const rows = await tx
      .select({ recordId: current.record_id, value: current.value, deleted: current.deleted })
      .from(current)
      .where(
        and(
          eq(current.owner_id, storageOwnerKey(owner)),
          scope,
          after === undefined ? undefined : sql`${current.record_id} ${binaryOrder} > ${after}`,
        ),
      )
      .orderBy(sql`${current.record_id} ${binaryOrder}`)
      .limit(100);
    if (!rows.length) return;
    diagnostics?.({ phase: "index-records-read", owner, records: rows.length });
    const input = rows.map((row) => ({
      record_id: row.recordId,
      query_values: encodeProjectionValue(
        derivedQueryValues(changes.definitions, {
          ...row,
          value: decodeProjectionValue(row.value ?? null),
        }),
      ),
    }));
    const merged = dialectExpression(
      sql`(target.query_values - ${removed}) || input.query_values`,
      sql`merge_objects(json_remove(target.query_values,${sql.join(
        changes.names.map((name) => sql`${`$.${JSON.stringify(projectionKey(name))}`}`),
        sql`,`,
      )}),input.query_values)`,
    );
    await tx.execute(sql`UPDATE records AS target SET query_values = ${merged}
      FROM ${jsonRows(JSON.stringify(input), "input", "record_id text, query_values jsonb")}
      WHERE target.owner_id = ${storageOwnerKey(owner)}
        AND target.record_id = input.record_id AND target.query_values IS DISTINCT FROM (${merged})`);
    after = rows.at(-1)!.recordId;
  }
};
