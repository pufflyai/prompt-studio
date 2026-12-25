import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { CountQuery, KindSchema } from "../core/types";
import { visibleJson } from "./document-storage";
import { queryField, windowSql } from "./query";
import { jsonPath } from "./registry";

export const countPlan = (query: CountQuery, definition?: KindSchema) => {
  const { countSql, filters } = windowSql(
    { kind: query.kind, where: query.where, prefix: query.prefix, limit: 1 },
    definition,
  );
  if (!query.groupBy) return { sql: countSql, filters };
  const field = queryField(query.groupBy, definition);
  const key = `COALESCE(CAST(${field} AS TEXT), 'null')`;
  // Group by the indexed expression. Grouping by its string conversion would
  // materialize and sort every matching row before returning the first group.
  const fixed = Object.keys(query.where ?? {}).some((name) => queryField(name, definition) === field);
  const sql = countSql.replace("SELECT count(*) AS n", `SELECT ${key} AS key, count(*) AS n`);
  return { sql: fixed ? sql : `${sql} GROUP BY ${field}`, filters };
};

export const countMatching = (db: Database, query: CountQuery, definition?: KindSchema) => {
  const { sql, filters } = countPlan(query, definition);
  if (!query.groupBy) return db.query<{ n: number }, SQLQueryBindings[]>(sql).get(...filters)!.n;
  const result: Record<string, number> = Object.create(null);
  let groups = 0;
  // Dynamic grouping expressions and their cursors belong to this request.
  const statement = db.prepare<{ key: string; n: number }, SQLQueryBindings[]>(sql);
  try {
    for (const { key, n } of statement.iterate(...filters)) {
      if (!n) continue;
      // JSON null and "null", for example, have the same public key.
      if (!Object.hasOwn(result, key) && ++groups > 1000)
        throw new Error("Record count exceeds 1000 groups. Narrow the filter.");
      result[key] = (result[key] ?? 0) + n;
    }
    return result;
  } finally {
    statement.finalize();
  }
};

export const valueBytes = (
  db: Database,
  query: Omit<CountQuery, "groupBy">,
  field: string,
  definition?: KindSchema,
) => {
  const plan = windowSql({ kind: query.kind, where: query.where, prefix: query.prefix, limit: 1 }, definition);
  const sql = plan.countSql.replace(
    "count(*)",
    `COALESCE(sum(length(CAST((${visibleJson}) -> ${jsonPath(field)} AS BLOB))), 0)`,
  );
  const value = db.query<{ n: number }, SQLQueryBindings[]>(sql).get(...plan.filters)!.n;
  if (!Number.isFinite(value)) throw new Error("Record aggregate is not finite");
  return value;
};
