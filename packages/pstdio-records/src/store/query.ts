import type { SQLQueryBindings } from "bun:sqlite";
import type { Json, WindowQuery } from "../core/types";
import { jsonField, ownerOf, sqlLiteral } from "./registry";

const scalar = (value: Json) => {
  if (value !== null && typeof value === "object") throw new Error("Window queries require scalar values");
  return typeof value === "boolean" ? Number(value) : value;
};

const seek = (query: WindowQuery, order: string, params: SQLQueryBindings[]) => {
  if (!query.after) return "";
  const [value, id] = query.after;
  const compare = query.desc ? "<" : ">";
  if (order === "id") {
    params.push(id);
    return ` AND id ${compare} ?`;
  }
  // SQLite tuple comparisons with NULL are unknown, so handle its ordering explicitly.
  if (value === null) {
    params.push(id);
    const same = `(${order} IS NULL AND id ${compare} ?)`;
    return ` AND (${same}${query.desc ? "" : ` OR ${order} IS NOT NULL`})`;
  }
  params.push(scalar(value), id);
  const tuple = `(${order}, id) ${compare} (?, ?)`;
  return ` AND (${tuple}${query.desc ? ` OR ${order} IS NULL` : ""})`;
};

export const windowSql = (query: WindowQuery) => {
  ownerOf(query.kind);
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 1000)
    throw new Error("Window limit must be 1..1000");
  if (query.offset !== undefined && (!Number.isInteger(query.offset) || query.offset < 0))
    throw new Error("Invalid window offset");
  const conditions = [`kind = ${sqlLiteral(query.kind)}`, "vdel = 0"];
  const filters: SQLQueryBindings[] = [];
  for (const [field, value] of Object.entries(query.where ?? {})) {
    const expression = jsonField(field);
    if (value === null) conditions.push(`${expression} IS NULL`);
    else {
      conditions.push(`${expression} = ?`);
      filters.push(scalar(value));
    }
  }
  const order = query.orderBy ? jsonField(query.orderBy) : "id";
  const direction = query.desc ? "DESC" : "ASC";
  const where = conditions.join(" AND ");
  const params = [...filters];
  const cursor = seek(query, order, params);
  const orderSql = order === "id" ? `id ${direction}` : `${order} ${direction}, id ${direction}`;
  params.push(query.limit + 1, query.after ? 0 : (query.offset ?? 0));
  return {
    sql: `SELECT id, val, rev FROM items WHERE ${where}${cursor} ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
    params,
    countSql: `SELECT count(*) AS n FROM items WHERE ${where}`,
    filters,
  };
};
