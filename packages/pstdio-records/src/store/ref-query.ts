import type { Database, SQLQueryBindings } from "bun:sqlite";
import { literalPrefix } from "./query";
import type { ReferenceQuery, RefRow } from "./types";

export type ReferenceTargetCursor = [string, string, string];
/** Host-only bounded metadata candidates. Values never enter these queries. */
export interface ReferenceTargetQuery {
  prefix: string;
  after?: ReferenceTargetCursor;
  limit: number;
  owner?: string;
  kind?: string;
  role?: string;
}
export const referenceSourceMetadataSql = "SELECT owner, kind FROM items WHERE id = ?";
export const referenceTargetPlan = (query: ReferenceTargetQuery) => {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200)
    throw new Error("Reference target limit must be 1..200");
  if (typeof query.prefix !== "string" || !query.prefix || query.prefix.includes("\0"))
    throw new Error("A nonempty literal reference prefix is required");
  if (query.after !== undefined) {
    if (
      !Array.isArray(query.after) ||
      query.after.length !== 3 ||
      query.after.some((value) => typeof value !== "string" || value.includes("\0")) ||
      !query.after[0].startsWith(query.prefix)
    )
      throw new Error("Invalid target cursor");
    return {
      sql: "SELECT src, role, dst FROM refs WHERE (dst, role, src) > (?, ?, ?) ORDER BY dst, role, src LIMIT ?",
      params: [...query.after, query.limit + 1] as SQLQueryBindings[],
    };
  }
  return {
    sql: "SELECT src, role, dst FROM refs WHERE dst >= ? ORDER BY dst, role, src LIMIT ?",
    params: [query.prefix, query.limit + 1] as SQLQueryBindings[],
  };
};
export const referenceTargetPage = (db: Database, query: ReferenceTargetQuery) => {
  const plan = referenceTargetPlan(query);
  const found = db.query<RefRow, SQLQueryBindings[]>(plan.sql).all(...plan.params);
  const raw: RefRow[] = [];
  for (const row of found) {
    if (!row.dst.startsWith(query.prefix)) break;
    raw.push(row);
  }
  const page = raw.slice(0, query.limit);
  const cursor = (row: RefRow) => [row.dst, row.role, row.src] as ReferenceTargetCursor;
  const metadata = db.query<{ owner: string; kind: string }, [string]>(referenceSourceMetadataSql);
  const rows = page.filter((row) => {
    if (query.role !== undefined && row.role !== query.role) return false;
    if (query.owner === undefined && query.kind === undefined) return true;
    const source = metadata.get(row.src);
    if (!source) return false;
    return (
      (query.owner === undefined || source.owner === query.owner) &&
      (query.kind === undefined || source.kind === query.kind)
    );
  });
  return {
    rows,
    targets: [...new Set(rows.map((row) => row.dst))],
    scanned: page.map(cursor),
    next: raw.length > query.limit ? cursor(page.at(-1)!) : null,
  };
};

const referenceSeek = (query: ReferenceQuery) => {
  if (!query.after) return undefined;
  if (query.after.length !== 3 || query.after.some((value) => typeof value !== "string"))
    throw new Error("Invalid reference cursor");
  if (query.role && query.dir === "in" && query.after[0] === query.role && query.after[2] === query.id)
    return { sql: "src > ?", params: [query.after[1]] };
  if (query.role && query.dir === "out" && query.after[0] === query.role && query.after[1] === query.id)
    return { sql: "dst > ?", params: [query.after[2]] };
  return { sql: "(role, src, dst) > (?, ?, ?)", params: query.after };
};
const binaryCompare = (left: string, right: string) => Buffer.compare(Buffer.from(left), Buffer.from(right));
const outgoingPrefixPlan = (query: ReferenceQuery) => {
  const prefix = query.dstPrefix!;
  literalPrefix(prefix);
  const role = query.role!;
  const after = query.after;
  let group = 1;
  if (after) group = binaryCompare(role, after[0]) || binaryCompare(query.id, after[1]);
  const continuation = after && group === 0 && binaryCompare(after[2], prefix) >= 0;
  const lower = continuation ? after[2] : prefix;
  return {
    sql: `SELECT src, role, dst FROM refs WHERE src = ? AND role = ? AND dst ${continuation ? ">" : ">="} ? ORDER BY dst LIMIT ?`,
    params: [query.id, role, lower, query.limit + 1] as SQLQueryBindings[],
    prefix,
    empty: group < 0,
  };
};
export const referencePlan = (query: ReferenceQuery) => {
  if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 1000)
    throw new Error("Reference limit must be 1..1000");
  const seek = referenceSeek(query);
  if (query.dir === "out" && query.role && query.dstPrefix !== undefined) return outgoingPrefixPlan(query);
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
    if (value && query.dir !== "out") {
      conditions.push(`EXISTS (SELECT 1 FROM items WHERE items.id = refs.src AND ${field} = ?)`);
      params.push(value);
    }
  if (seek) {
    conditions.push(seek.sql);
    params.push(...seek.params);
  }
  let order = "role, src, dst";
  if (query.role) order = query.dir === "in" ? "src" : "dst";
  return {
    sql: `SELECT src, role, dst FROM refs WHERE ${conditions.join(" AND ")} ORDER BY ${order} LIMIT ?`,
    params: [...params, query.limit + 1],
    prefix: undefined,
    empty: false,
  };
};
const outgoingSourceMatches = (db: Database, query: ReferenceQuery) => {
  if (query.dir !== "out" || (!query.owner && !query.kind)) return true;
  const source = db.query<{ owner: string; kind: string }, [string]>(referenceSourceMetadataSql).get(query.id);
  return !!source && (!query.owner || source.owner === query.owner) && (!query.kind || source.kind === query.kind);
};
export const referencePage = (db: Database, query: ReferenceQuery) => {
  const plan = referencePlan(query);
  if (plan.empty || !outgoingSourceMatches(db, query)) return { rows: [] as RefRow[], next: null };
  const found = db.query<RefRow, SQLQueryBindings[]>(plan.sql).all(...plan.params);
  const rows: RefRow[] = [];
  for (const row of found) {
    if (plan.prefix !== undefined && !row.dst.startsWith(plan.prefix)) break;
    rows.push(row);
  }
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    rows: page,
    next: rows.length > query.limit && last ? ([last.role, last.src, last.dst] as [string, string, string]) : null,
  };
};
export const hasReference = (db: Database, id: string, dir: "in" | "out") =>
  !!db.query(`SELECT 1 FROM refs WHERE ${dir === "in" ? "dst" : "src"} = ? LIMIT 1`).get(id);
