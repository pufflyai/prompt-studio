import type { Database, SQLQueryBindings } from "bun:sqlite";
import { literalPrefix } from "./query";
import type { ReferenceQuery, RefRow } from "./types";

export const referencePage = (db: Database, query: ReferenceQuery) => {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 1000)
    throw new Error("Reference limit must be1..1000");
  const conditions = [`${query.dir === "out" ? "src" : "dst"} = ?`];
  const params: SQLQueryBindings[] = [query.id];
  if (query.dstPrefix !== undefined) {
    conditions.push("dst GLOB ?");
    params.push(literalPrefix(query.dstPrefix));
  }
  if (query.role) {
    conditions.push("role = ?");
    params.push(query.role);
  }
  for (const [field, value] of [
    ["owner", query.owner],
    ["kind", query.kind],
  ])
    if (value) {
      conditions.push(`EXISTS (SELECT 1 FROM items WHERE items.id = refs.src AND ${field} = ?)`);
      params.push(value);
    }
  if (query.after) {
    if (query.after.length !== 3 || query.after.some((value) => typeof value !== "string"))
      throw new Error("Invalid reference cursor");
    conditions.push("(role, src, dst) > (?, ?, ?)");
    params.push(...query.after);
  }
  const rows = db
    .query<RefRow, SQLQueryBindings[]>(
      `SELECT src, role, dst FROM refs WHERE ${conditions.join(" AND ")} ORDER BY role, src, dst LIMIT ?`,
    )
    .all(...params, query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    rows: page,
    next: rows.length > query.limit && last ? ([last.role, last.src, last.dst] as [string, string, string]) : null,
  };
};

export const hasReference = (db: Database, id: string, dir: "in" | "out") =>
  !!db.query(`SELECT 1 FROM refs WHERE ${dir === "in" ? "dst" : "src"} = ? LIMIT 1`).get(id);
