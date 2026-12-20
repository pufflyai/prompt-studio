import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { CountQuery, KindSchema } from "../core/types";
import { visibleJson } from "./document-storage";
import { queryField, windowSql } from "./query";
import { jsonPath } from "./registry";

export const countMatching = (db: Database, query: CountQuery, definition?: KindSchema) => {
  const plan = windowSql({ kind: query.kind, where: query.where, prefix: query.prefix, limit: 1 }, definition);
  if (!query.groupBy) return db.query<{ n: number }, SQLQueryBindings[]>(plan.countSql).get(...plan.filters)!.n;
  const field = `COALESCE(CAST(${queryField(query.groupBy, definition)} AS TEXT), 'null')`;
  const sql = plan.countSql.replace("SELECT count(*) AS n", `SELECT ${field} AS key, count(*) AS n`);
  const result: Record<string, number> = Object.create(null);
  for (const row of db
    .query<{ key: string; n: number }, SQLQueryBindings[]>(`${sql} GROUP BY ${field}`)
    .iterate(...plan.filters))
    result[row.key] = row.n;
  return result;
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
