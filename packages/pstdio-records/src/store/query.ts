import type { Database, SQLQueryBindings } from "bun:sqlite";
import { fieldKeys, joinPath } from "../core/paths";
import { usesDocument } from "../core/query-shape";
import type { Json, KindSchema, WindowQuery } from "../core/types";
import { visibleJson } from "./document-storage";
import { jsonField, jsonPath, ownerOf, sqlLiteral } from "./registry";

const scalar = (value: Json) => {
  if (value !== null && typeof value === "object") throw new Error("Window queries require scalar values");
  return typeof value === "boolean" ? Number(value) : value;
};
export const literalPrefix = (value: string) => {
  if (typeof value !== "string" || value.includes("\0")) throw new Error("Invalid literal prefix");
  return `${value.replace(/[?*[]/g, (char) => `[${char}]`)}*`;
};

interface Seek {
  condition: string;
  values: SQLQueryBindings[];
  order: string;
}
const seek = (query: WindowQuery, order: string, where: string, filters: SQLQueryBindings[]) => {
  const branches: Seek[] = [];
  if (!query.after) return [{ condition: "", values: [], order }];
  const [value, id] = query.after;
  const compare = query.desc ? "<" : ">";
  if (order === "id") return [{ condition: ` AND id ${compare} ?`, values: [id], order }];
  if (value === null) {
    branches.push({ condition: ` AND ${order} IS NULL AND id ${compare} ?`, values: [id], order: "id" });
    // MIN skips the NULL index prefix; IS NOT NULL alone scans that prefix.
    if (!query.desc)
      branches.push({
        condition: ` AND ${order} >= (SELECT min(${order}) FROM items WHERE ${where})`,
        values: filters,
        order,
      });
  } else {
    branches.push({
      condition: ` AND ${order} = ? AND id ${compare} ?`,
      values: [scalar(value), id],
      order: "id",
    });
    branches.push({ condition: ` AND ${order} ${compare} ?`, values: [scalar(value)], order });
    if (query.desc) branches.push({ condition: ` AND ${order} IS NULL`, values: [], order: "id" });
  }
  return branches;
};

// Unregistered kinds can arrive before an extension is installed. Hydrate their fields too.
export const queryField = (field: string, definition?: KindSchema) => {
  if (field === "id") return "id";
  const pointer = joinPath(...fieldKeys(field));
  if (
    definition &&
    !usesDocument(definition, pointer) &&
    definition.indexes?.some((index) => index.some((key) => joinPath(...fieldKeys(key)) === pointer))
  )
    return jsonField(field);
  return `json_extract(${visibleJson}, ${jsonPath(field)})`;
};

export const windowSql = (query: WindowQuery, definition?: KindSchema) => {
  ownerOf(query.kind);
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 1000)
    throw new Error("Window limit must be 1..1000");
  if (query.offset !== undefined && (!Number.isInteger(query.offset) || query.offset < 0))
    throw new Error("Invalid window offset");
  const conditions = [`kind = ${sqlLiteral(query.kind)}`, "vdel = 0"];
  const filters: SQLQueryBindings[] = [];
  for (const [field, value] of Object.entries(query.where ?? {})) {
    const expression = queryField(field, definition);
    if (value === null) conditions.push(`${expression} IS NULL`);
    else {
      conditions.push(`${expression} = ?`);
      filters.push(scalar(value));
    }
  }
  if (query.prefix) {
    conditions.push(`${queryField(query.prefix.field, definition)} GLOB ?`);
    filters.push(literalPrefix(query.prefix.value));
  }
  const order = query.orderBy ? queryField(query.orderBy, definition) : "id";
  const direction = query.desc ? "DESC" : "ASC";
  const where = conditions.join(" AND ");
  // Scalar ranges preserve index seeks for expression indexes, ties and SQLite's NULL ordering.
  const ranges = seek(query, order, where, filters).map((branch) => {
    const orderSql = branch.order === "id" ? `id ${direction}` : `${branch.order} ${direction}, id ${direction}`;
    return {
      sql: `SELECT id, ${visibleJson} AS val, rev FROM items WHERE ${where}${branch.condition} ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
      params: [...filters, ...branch.values],
    };
  });
  return {
    ranges,
    countSql: `SELECT count(*) AS n FROM items WHERE ${where}`,
    filters,
  };
};

/** A cached EXPLAIN reader can block a later WAL checkpoint on Bun 1.4.4. */
export const explainQuery = (db: Database, sql: string, params: SQLQueryBindings[]) => {
  const statement = db.prepare<{ detail: string }, SQLQueryBindings[]>(`EXPLAIN QUERY PLAN ${sql}`);
  try {
    return statement.all(...params).map((row) => row.detail);
  } finally {
    statement.finalize();
  }
};
