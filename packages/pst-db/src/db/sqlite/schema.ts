import type { Database } from "bun:sqlite";
import { getTableName, is, SQL } from "drizzle-orm";
import { getTableConfig, type PgColumn, PgDialect, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../schemas.pg";

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;
const names = (columns: { name: string }[]) => columns.map((c) => quote(c.name)).join(",");
function missingName(): never {
  throw Error("Missing schema index column");
}
const dialect = new PgDialect();
function expression(table: string, value: SQL) {
  const query = dialect.sqlToQuery(value);
  if (query.params.length) throw Error("Schema expressions require constants");
  return query.sql.replaceAll(`${quote(table)}.`, "").replaceAll("'{}'::jsonb", "'{}'");
}
function columnDefinition(column: PgColumn) {
  const name = quote(column.name);
  const kind = column.getSQLType();
  let type = "TEXT";
  if (kind === "bytea") type = "BLOB";
  if (["integer", "bigint", "bigserial", "boolean"].includes(kind)) type = "INTEGER";
  const parts = [name, type];
  if (kind === "bigserial") parts.push("PRIMARY KEY AUTOINCREMENT");
  else if (column.primary) parts.push("PRIMARY KEY", column.generatedIdentity ? "AUTOINCREMENT" : "");
  if (column.notNull) parts.push("NOT NULL");
  if (column.default !== undefined) {
    const value =
      column.dataType === "array" ? JSON.stringify(column.default) : column.mapToDriverValue(column.default);
    parts.push("DEFAULT", typeof value === "string" ? literal(value) : String(value));
  }
  if (kind === "boolean") parts.push(`CHECK(${name} IN (0,1))`);
  if (kind === "text[]") parts.push(`CHECK(json_type(${name})='array')`);
  if (kind === "jsonb") parts.push(`CHECK(${name} IS NULL OR json_valid(${name}))`);
  if (column.enumValues?.length) parts.push(`CHECK(${name} IN (${column.enumValues.map(literal).join(",")}))`);
  return parts.join(" ");
}

function tableDefinition(table: PgTable) {
  const t = getTableConfig(table);
  const columns = t.columns.map(columnDefinition);
  const indexes: string[] = [];
  const primary = t.columns.some((c) => c.getSQLType() === "bigserial") ? "UNIQUE" : "PRIMARY KEY";
  for (const key of t.primaryKeys) columns.push(`${primary} (${names(key.columns)})`);
  for (const key of t.uniqueConstraints) {
    columns.push(`UNIQUE (${names(key.columns)})`);
    if (key.nullsNotDistinct) {
      const nullable = key.columns.filter((c) => !c.notNull);
      if (nullable.length !== 1) throw Error("Unsupported nullable key");
      indexes.push(
        `CREATE UNIQUE INDEX ${quote(`${key.getName()!}_null`)} ON ${quote(t.name)}(${names(key.columns.filter((c) => c.notNull))}) WHERE ${quote(nullable[0]!.name)} IS NULL`,
      );
    }
  }
  for (const fk of t.foreignKeys) {
    const ref = fk.reference();
    columns.push(
      `FOREIGN KEY (${names(ref.columns)}) REFERENCES ${quote(getTableName(ref.foreignTable))}(${names(ref.foreignColumns)}) ON DELETE ${fk.onDelete ?? "NO ACTION"}`,
    );
  }
  for (const check of t.checks) columns.push(`CHECK(${expression(t.name, check.value)})`);
  for (const { config } of t.indexes) {
    if (config.method === "gin") continue;
    const keys = config.columns.map((c) =>
      is(c, SQL) ? expression(t.name, c) : quote("name" in c && c.name ? c.name : missingName()),
    );
    const condition = config.where ? ` WHERE ${expression(t.name, config.where)}` : "";
    indexes.push(
      `CREATE ${config.unique ? "UNIQUE " : ""}INDEX ${quote(config.name!)} ON ${quote(t.name)}(${keys.join(",")})${condition}`,
    );
  }
  return [`CREATE TABLE ${quote(t.name)}(${columns.join(",")}) STRICT`, ...indexes];
}

export const applicationId = 0x50535441;
export const version = 1;

function* definitions() {
  for (const entry of new Set(Object.values(schema))) {
    if (is(entry, PgTable)) yield* tableDefinition(entry);
  }
}

// Until there is an upgrade path, refuse a home created from incompatible
// table definitions even if a future author forgets to advance user_version.
export function verifySchema(db: Database) {
  const existing = new Set(
    db
      .query<{ sql: string }, []>("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL")
      .all()
      .map((row) => row.sql),
  );
  for (const statement of definitions())
    if (!existing.has(statement)) throw Error("Incompatible Prompt Studio SQLite schema");
}

export function initialize(db: Database) {
  db.transaction(() => {
    for (const statement of definitions()) db.exec(statement);
    db.exec(`PRAGMA application_id=${applicationId}; PRAGMA user_version=${version}`);
  }).immediate();
}
