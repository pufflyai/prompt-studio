import { isDeepStrictEqual } from "node:util";
import { sql } from "drizzle-orm";
import { type OrderedRecord, observeOrderedRecord, orderedBody } from "pst-sync/records";
import type { Json } from "pst-sync-contracts";
import { canonicalRecordFromRow, stableRecordColumns } from "../legacy/services/extension-storage/ordered-record-row";
import { jsonBatches } from "../services/extension-storage/json-batches";
import { decodeProjectionValue } from "../services/extension-storage/record-projection-codec";
import type { DbClient } from "./connection.pglite";
import type { records } from "./schemas.pg";
import { readUpgradeRows } from "./upgrade-rows";

type Stored = typeof records.$inferSelect;

function localRecord(row: Stored): OrderedRecord | undefined {
  const previous = canonicalRecordFromRow(row);
  // A deleted projection alone has no retained body from which to restore a record.
  if (row.deleted && !previous) return;
  const lifetime = row.record_lifetime || previous?.lifetime || "initial";
  const record = {
    ...previous,
    recordId: row.record_id,
    deleted: row.deleted,
    lifetime,
    stamps: previous?.stamps ?? {},
  };
  if (row.deleted && previous) return { ...record, value: previous.value };
  if (previous && (Object.keys(previous.texts ?? {}).length || Object.keys(orderedBody(previous).nativeSources).length))
    return;
  const body = previous?.value;
  // Preserve literal bodies and absent channels when their public projection already matches.
  const projected = previous && orderedBody(previous);
  const value: Record<string, Json> = body && typeof body === "object" && !Array.isArray(body) ? { ...body } : {};
  let changed = false;
  for (const key of ["value", "asset", "shared"] as const) {
    const visible = decodeProjectionValue(row[key]);
    if (!projected || !isDeepStrictEqual(projected[key], visible)) {
      value[key] = visible;
      changed = true;
    }
  }
  return { ...record, value: previous && !changed ? previous.value : value };
}

/** Local 0.46 projections can still carry a content hash even after their owner
 * acquired an ordered journal. Materialize the visible state before issuing its
 * ordered revision, so the first edit cannot restore an older canonical value. */
export async function upgradeReleasedLocalRecords(db: DbClient) {
  const where = sql`revision ~ '^[0-9a-f]{64}$' AND native_sources='{}'::jsonb
    AND (NOT deleted OR base IS NOT NULL OR meta IS NOT NULL)
    AND (meta->>'retained' IS DISTINCT FROM '1' OR base IS NOT NULL)
    AND EXISTS (SELECT 1 FROM owners o WHERE o.id=t.owner_id AND NOT o.joined
      AND (coalesce(o.epoch,'')='' OR o.epoch LIKE 'local:%'))
    AND NOT EXISTS (SELECT 1 FROM operations op WHERE op.owner_id=t.owner_id
      AND op.envelope IS NOT NULL AND op.settled_epoch IS NULL AND op.touches @> ARRAY[t.record_id])`;
  type Update = ReturnType<typeof stableRecordColumns> & { owner_id: number; record_id: string; revision: string };
  let page: Update[] = [],
    size = 0;
  const flush = async () => {
    for (const batch of jsonBatches(page))
      await db.execute(sql`UPDATE records r SET value=v.value, asset=v.asset, shared=v.shared,
        native_sources=v.native_sources,record_lifetime=v.record_lifetime,meta=v.meta,base=NULL,revision=v.revision
        FROM jsonb_to_recordset(${batch}::jsonb) AS v(owner_id int,record_id text,value jsonb,asset jsonb,
          shared jsonb,native_sources jsonb,record_lifetime text,meta jsonb,revision text)
        WHERE (r.owner_id,r.record_id)=(v.owner_id,v.record_id)`);
    page = [];
    size = 0;
  };
  for await (const raw of readUpgradeRows(db, { table: "records", keys: ["owner_id", "record_id"], where })) {
    const row = raw as Stored;
    const record = localRecord(row);
    if (!record) continue;
    const update = {
      owner_id: row.owner_id,
      record_id: row.record_id,
      ...stableRecordColumns(record),
      revision: await observeOrderedRecord(record),
    };
    const bytes = Buffer.byteLength(JSON.stringify(update));
    if (page.length && (page.length >= 100 || size + bytes > 4 * 1024 * 1024)) await flush();
    page.push(update);
    size += bytes;
  }
  await flush();
}
