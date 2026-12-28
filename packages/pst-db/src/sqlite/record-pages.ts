import type { Database } from "bun:sqlite";
import {
  type OrderedOperation,
  type OrderedRecord,
  observeOrderedRecord,
  orderedBody,
  orderedProjection,
} from "pst-sync/records";
import { type Json, storageLimits } from "pst-sync-contracts";

interface Cursor {
  group?: string;
  revision: string;
  position: string;
  id: string;
}

export const key = (value: string) => {
  if (!value || value.includes("\0") || Buffer.from(value).toString() !== value) throw Error("Invalid SQLite key");
  return value;
};
const bounded = (limit: number) => {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > storageLimits.queryLimit) throw Error("Invalid page limit");
  return limit;
};

export function pageOffset(offset: number, after: unknown) {
  if (!Number.isSafeInteger(offset) || offset < 0 || (offset > 0 && after)) throw Error("Invalid page offset");
  return offset;
}

export function readers(db: Database, revision: () => string) {
  const page = db.transaction((limit: number, after?: Cursor, group?: string, offset = 0) => {
    const at = revision();
    if (after && (after.revision !== at || after.group !== group)) throw Error("Page cursor is stale");
    const filter = group === undefined ? "" : " AND category=?";
    const rows = db
      .query<{ id: string; position: string; fields: string }, (string | number)[]>(
        `SELECT id,position,fields FROM projection WHERE (position,id)>(?,?)${filter} ORDER BY position,id LIMIT ? OFFSET ?`,
      )
      .all(
        after?.position ?? "",
        after?.id ?? "",
        ...(group === undefined ? [] : [key(group)]),
        bounded(limit) + 1,
        pageOffset(offset, after),
      );
    const last = rows[limit - 1];
    const next = rows.length > limit ? { position: last.position, id: last.id, revision: at, group } : undefined;
    return {
      revision: at,
      next,
      rows: rows.slice(0, limit).map((r) => ({ id: r.id, fields: JSON.parse(r.fields) as Json })),
      groups: db
        .query<{ group: string; count: number }, []>(
          "SELECT category AS [group],total AS count FROM counts ORDER BY category",
        )
        .all(),
    };
  });
  const pending = (limit: number) =>
    db
      .query<{ envelope: string }, [number]>(
        "SELECT envelope FROM operations WHERE envelope IS NOT NULL ORDER BY seq LIMIT ?",
      )
      .all(bounded(limit))
      .map((r) => JSON.parse(r.envelope) as OrderedOperation);
  // Namespace addresses end in a comma. The next byte bounds the exact
  // primary-key range even for names containing quotes, % or non-ASCII text.
  const namespacePage = async (prefix: string, limit: number, after?: string) => {
    if (!key(prefix).endsWith(",") || (after !== undefined && !key(after).startsWith(prefix)))
      throw Error("Invalid namespace");
    const rows = db
      .query<{ body: string }, [string, string, number]>(
        "SELECT body FROM records WHERE id>? AND id<? AND json_extract(body,'$.deleted')=0 ORDER BY id LIMIT ?",
      )
      .all(after ?? prefix, `${prefix.slice(0, -1)}-`, bounded(limit) + 1);
    const records = await Promise.all(
      rows.slice(0, limit).map((row) => orderedProjection(JSON.parse(row.body) as OrderedRecord)),
    );
    return { records, next: rows.length > limit ? records.at(-1)!.recordId : undefined };
  };
  const firstAt = (position: string) =>
    db
      .query<{ id: string }, [string]>("SELECT id FROM projection WHERE position=? ORDER BY id LIMIT 1")
      .get(key(position))?.id;
  // Filter in the blob key range. A scoped list only materializes matching
  // records and never hashes observations for unchanged files.
  const filePage = (type: string, id: string | null, after = '["blob-file",') => {
    if (!after.startsWith('["blob-file",')) throw Error("Invalid file cursor");
    return db
      .query<{ body: string }, [string, string | null, string, number]>(
        `SELECT body FROM records WHERE id>? AND id<'["blob-file"-'
       AND json_extract(body,'$.deleted')=0
       AND json_extract(body,'$.value.value.scopeId') IS ?
       AND json_extract(body,'$.value.value.scopeType')=?
       ORDER BY id LIMIT ?`,
      )
      .all(after, id, type, storageLimits.queryLimit)
      .map(({ body }) => {
        const record = JSON.parse(body) as OrderedRecord;
        return { recordId: record.recordId, exists: true, deleted: record.deleted, ...orderedBody(record) };
      });
  };
  return { page, pending, namespacePage, filePage, firstAt };
}

export function reader(get: (id: string) => OrderedRecord | undefined) {
  return async (id: string) => {
    const record = get(id);
    if (record) return orderedProjection(record);
    return {
      recordId: id,
      exists: false,
      deleted: false,
      value: null,
      asset: null,
      shared: null,
      revision: await observeOrderedRecord(undefined),
    };
  };
}
