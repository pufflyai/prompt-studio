import { and, asc, gt } from "drizzle-orm";
import type { StorageOwner } from "pstdio-sync";
import type { OrderedRecord } from "pstdio-sync/records";
import { records as canonical } from "../../db/schemas.pg";
import { canonicalRecordPredicate } from "./ordered-record-row";
import { type OrderedTransaction, orderedOwnerWhere } from "./ordered-sql";
import { retainedHash } from "./retained-page-format";
import { createRetainedPages } from "./retained-pages";
import { type RetainedRecord, readCanonicalRecord, validateRetainedRecord } from "./retained-records";

/** SQL canonical state after a record ID, ordered by ID when limited to one page; `last` is undefined when empty. */
export const canonicalRecordPage = async (
  tx: OrderedTransaction,
  owner: StorageOwner,
  after?: string,
  limit?: number,
) => {
  const query = tx
    .select()
    .from(canonical)
    .where(
      and(
        orderedOwnerWhere(canonical, owner),
        canonicalRecordPredicate(canonical),
        after === undefined ? undefined : gt(canonical.record_id, after),
      ),
    );
  const rows = limit === undefined ? await query : await query.orderBy(asc(canonical.record_id)).limit(limit);
  const records = new Map<string, OrderedRecord>();
  for (const row of rows) {
    const record = await readCanonicalRecord(tx, owner, row);
    if (record) records.set(row.record_id, record);
  }
  return { records, last: rows.at(-1)?.record_id };
};

/** SQL-purged deleted canonical authority that the given SQL records do not already hold. */
export const retainedCheckpointRecords = async (
  tx: OrderedTransaction,
  owner: StorageOwner,
  records: ReadonlyMap<string, OrderedRecord>,
) => {
  const retained = new Map<string, OrderedRecord>();
  for await (const { key, value } of createRetainedPages<RetainedRecord>(tx, owner, "tombstones").entries(
    new Set([...records.keys()].map(retainedHash)),
  ))
    if (!records.has(key)) retained.set(key, (await validateRetainedRecord(key, value)).record);
  return retained;
};

/** A complete relay checkpoint also carries SQL-purged deleted canonical authority. */
export const checkpointCanonicalRecords = async (tx: OrderedTransaction, owner: StorageOwner) => {
  const { records } = await canonicalRecordPage(tx, owner);
  for (const [id, record] of await retainedCheckpointRecords(tx, owner, records)) records.set(id, record);
  return records;
};
