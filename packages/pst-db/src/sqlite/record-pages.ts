import type { Database } from "bun:sqlite";
import type { OrderedOperation } from "pst-sync/records";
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

export function readers(db: Database, revision: () => string) {
  const page = db.transaction((limit: number, after?: Cursor, group?: string) => {
    const at = revision();
    if (after && (after.revision !== at || after.group !== group)) throw Error("Page cursor is stale");
    const filter = group === undefined ? "" : " AND category=?";
    const rows = db
      .query<{ id: string; position: string; fields: string }, (string | number)[]>(
        `SELECT id,position,fields FROM projection WHERE (position,id)>(?,?)${filter} ORDER BY position,id LIMIT ?`,
      )
      .all(after?.position ?? "", after?.id ?? "", ...(group === undefined ? [] : [key(group)]), bounded(limit) + 1);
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
  return { page, pending };
}
