import type { Database } from "bun:sqlite";
import { type Json, storageLimits } from "pst-sync-contracts";

import { pageOffset } from "./record-pages";

interface Links {
  outgoing: boolean;
  incoming: boolean;
}
interface Relation {
  key: string;
  references: string;
  active: (fields: Json) => boolean;
}
type Selection = {
  // null excludes the row. Otherwise the result is its serialized group.
  select: (fields: Json, links: Links) => string | null;
  relation?: Relation;
};
type Boundary = { instant: number; position: string; id: string };

const limit = (n: number) => {
  if (!Number.isSafeInteger(n) || n < 1 || n > storageLimits.queryLimit) throw Error("Invalid page bound");
  return n + 1;
};

// Membership sets are ephemeral and contain only relationship keys. Resolve
// both directions in the same statement as the aggregate that requests them.
const linked = `WITH active AS MATERIALIZED (
 SELECT json_extract(fields,?1) AS node,json_extract(fields,?2) AS edges
 FROM projection WHERE member_active(fields)
)
SELECT selected_bin(fields,
 EXISTS(SELECT 1 FROM json_each(projection.fields,?2) AS e WHERE e.value IN (SELECT node FROM active)),
 json_extract(fields,?1) IN (SELECT e.value FROM active,json_each(active.edges) AS e)) AS bucket FROM projection`;
const plain = "SELECT selected_bin(fields,0,0) AS bucket FROM projection";

export function selectionReader(db: Database, revision: () => string) {
  let current: Selection | undefined;
  // Query-local functions cannot outlive one synchronous SQLite statement.
  db.function("selected_bin", (body: string, outgoing: number, incoming: number) => {
    if (!current) throw Error("Missing selection");
    return current.select(JSON.parse(body), { outgoing: Boolean(outgoing), incoming: Boolean(incoming) });
  });
  db.function("member_active", (body: string) => {
    if (!current?.relation) throw Error("Missing relation");
    return Number(current.relation.active(JSON.parse(body)));
  });
  const snapshot = db.transaction((run: () => unknown) => {
    revision();
    return run();
  });
  const usingSelection = <T>(selection: Selection, run: () => T) => {
    if (current) throw Error("Nested projection query");
    current = selection;
    try {
      return snapshot(run) as T;
    } finally {
      current = undefined;
    }
  };
  const aggregate = (selection: Selection, bound: number) =>
    usingSelection(selection, () => {
      const { relation } = selection;
      const sql = `WITH buckets AS MATERIALIZED (${relation ? linked : plain})
 SELECT bucket,count(*) AS total FROM buckets WHERE bucket IS NOT NULL GROUP BY bucket LIMIT ?`;
      const rows = db
        .query<{ bucket: string; total: number }, (string | number)[]>(sql)
        .all(...(relation ? [relation.key, relation.references] : []), limit(bound));
      if (rows.length > bound) throw Error("Too many groups");
      return rows.map(({ bucket, total }) => ({ value: JSON.parse(bucket) as Json, count: total }));
    });

  // A restart by offset needs the first offset + size + 1 sorted keys. Only the
  // selected IDs fetch the result fields. Position and ID break equal timestamps.
  const ordered = (select: Selection["select"], path: string, size: number, after?: Boundary, offset = 0) =>
    usingSelection({ select }, () => {
      const cursor = after ? "AND (-json_extract(fields,?1),position,id)>(?,?,?)" : "";
      const rows = db
        .query<{ id: string; position: string; instant: number; fields: string }, (string | number)[]>(
          `WITH hits AS MATERIALIZED (
 SELECT id,position,json_extract(fields,?1) AS instant FROM projection
 WHERE selected_bin(fields,0,0) IS NOT NULL ${cursor}
 ORDER BY instant DESC,position,id LIMIT ? OFFSET ?)
 SELECT hits.*,projection.fields FROM hits JOIN projection USING(id)
 ORDER BY instant DESC,hits.position,hits.id`,
        )
        .all(
          path,
          ...(after ? [-after.instant, after.position, after.id] : []),
          limit(size),
          pageOffset(offset, after),
        );
      const last = rows[size - 1];
      const next = rows.length > size ? { instant: last.instant, position: last.position, id: last.id } : undefined;
      return { next, rows: rows.slice(0, size).map(({ fields, id }) => ({ id, fields: JSON.parse(fields) as Json })) };
    });
  return { aggregate, ordered };
}
