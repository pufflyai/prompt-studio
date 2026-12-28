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
  const projected = db.query<{ fields: string }, [string]>("SELECT fields FROM projection WHERE id=?");
  const get = (id: string) => {
    const row = projected.get(id);
    return row ? (JSON.parse(row.fields) as Json) : undefined;
  };
  // Read only the relationship keys, never the projected card, for filtering.
  const link = db.query<{ keys: string }, [string, string, string, string]>(
    "SELECT json_array(fields->?2,fields->?3,fields->?4) AS keys FROM projection WHERE id=?1",
  );
  const keys = (id: string, paths: [string, string, string]) => {
    const row = link.get(id, ...paths);
    return row ? (JSON.parse(row.keys) as Json[]) : undefined;
  };
  // Bun forbids re-entering the connection from a SQL function. Stream
  // references before the statement. Neither titles nor reasons accumulate.
  function* references(path: string) {
    const statement = db.query<{ value: string }, [string]>(
      "SELECT json_extract(fields,?1) AS value FROM projection WHERE json_type(fields,?1)='text'",
    );
    for (const row of statement.iterate(path)) yield row.value;
  }
  // Stream three scalar fields for grouped progress without loading
  // ticket bodies or retaining the source rows.
  function* triples(paths: [string, string, string]) {
    const statement = db.query<{ fields: string }, [string, string, string]>(
      "SELECT json_array(fields->?1,fields->?2,fields->?3) AS fields FROM projection",
    );
    for (const row of statement.iterate(...paths)) yield JSON.parse(row.fields) as Json[];
  }
  // An ordinary saved filter can walk the same position index as the
  // unfiltered board, stopping as soon as the next page is known to exist.
  const positioned = (
    select: Selection["select"],
    size: number,
    after?: { position: string; id: string },
    offset = 0,
  ) =>
    usingSelection({ select }, () => {
      const rows = db
        .query<{ id: string; position: string; fields: string }, [string, string, number, number]>(
          "SELECT id,position,fields FROM projection WHERE (position,id)>(?,?) AND selected_bin(fields,0,0) IS NOT NULL ORDER BY position,id LIMIT ? OFFSET ?",
        )
        .all(after?.position ?? "", after?.id ?? "", limit(size), pageOffset(offset, after));
      const last = rows[size - 1];
      return {
        next: rows.length > size ? { id: last.id, position: last.position } : undefined,
        rows: rows.slice(0, size).map(({ fields, id }) => ({ id, fields: JSON.parse(fields) as Json })),
      };
    });
  return { aggregate, ordered, positioned, get, keys, references, triples };
}
