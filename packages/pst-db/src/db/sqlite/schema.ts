import type { Database } from "bun:sqlite";
import { getTableName, is, SQL } from "drizzle-orm";
import { getTableConfig, type SQLiteColumn, SQLiteSyncDialect, SQLiteTable } from "drizzle-orm/sqlite-core";
import * as schema from "./tables";

export const applicationId = 0x50535441;
export const version = 2;
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
const literal = (text: string) => `'${text.replaceAll("'", "''")}'`;
const names = (columns: { name: string }[]) => columns.map((c) => quote(c.name)).join(",");
const dialect = new SQLiteSyncDialect();
function expression(table: string, value: SQL) {
  const query = dialect.sqlToQuery(value);
  if (query.params.length) throw Error("Schema expressions require constants");
  return query.sql.replaceAll(quote(table) + ".", "").replaceAll("`" + table + "`.", "");
}

function columnDefinition(table: string, column: SQLiteColumn) {
  const name = quote(column.name);
  const parts = [name, column.getSQLType().toUpperCase()];
  if (column.primary) parts.push("PRIMARY KEY");
  if ("autoIncrement" in column && column.autoIncrement) parts.push("AUTOINCREMENT");
  if (column.notNull) parts.push("NOT NULL");
  if (column.generated) {
    const expr = column.generated.as;
    if (!is(expr, SQL)) throw Error("Expected a SQLite expression");
    parts.push(`AS (${expression(table, expr)}) VIRTUAL`);
  }
  if (column.default !== undefined) {
    const value = column.mapToDriverValue(column.default);
    parts.push("DEFAULT", typeof value === "string" ? literal(value) : String(value));
  }
  if (column.dataType === "boolean") parts.push(`CHECK(${name} IN (0,1))`);
  if (column.dataType === "json") {
    const array = column.name === "scopes" || column.name === "touches";
    const valid = array ? `json_type(${name})='array'` : `json_valid(${name})`;
    parts.push(`CHECK(${name} IS NULL OR ${valid})`);
  }
  if (column.enumValues?.length) parts.push(`CHECK(${name} IN (${column.enumValues.map(literal).join(",")}))`);
  return parts.join(" ");
}

// Small compound keys can own the table directly. Keep rowids for large
// values and secondary indexes which would otherwise repeat a wide key.
const clustered = new Set([
  "asset_transfers",
  "recovery_points",
  "recovery_point_owners",
  "resource_prefixes",
  "project_extensions",
  "session_submissions",
  "preferences",
  "resource_links",
]);
function tableDefinition(table: SQLiteTable) {
  const t = getTableConfig(table);
  const columns = t.columns.map((column) => columnDefinition(t.name, column));
  for (const key of t.primaryKeys) columns.push(`PRIMARY KEY (${names(key.columns)})`);
  for (const key of t.uniqueConstraints) columns.push(`UNIQUE (${names(key.columns)})`);
  for (const fk of t.foreignKeys) {
    const ref = fk.reference();
    columns.push(
      `FOREIGN KEY (${names(ref.columns)}) REFERENCES ${quote(getTableName(ref.foreignTable))}(${names(ref.foreignColumns)}) ON DELETE ${fk.onDelete ?? "NO ACTION"}`,
    );
  }
  for (const check of t.checks) columns.push(`CHECK(${expression(t.name, check.value)})`);
  const indexes = t.indexes.map(({ config }) => {
    const keys = config.columns.map((c) => (is(c, SQL) ? expression(t.name, c) : quote(c.name)));
    const condition = config.where ? ` WHERE ${expression(t.name, config.where)}` : "";
    return `CREATE ${config.unique ? "UNIQUE " : ""}INDEX ${quote(config.name)} ON ${quote(t.name)}(${keys.join(",")})${condition}`;
  });
  const suffix = clustered.has(t.name) ? ", WITHOUT ROWID" : "";
  return { name: t.name, create: `CREATE TABLE ${quote(t.name)}(${columns.join(",")}) STRICT${suffix}`, indexes };
}
export const layout = [...new Set(Object.values(schema))]
  .filter((value) => is(value, SQLiteTable))
  .map(tableDefinition);
export function verifySchema(db: Database) {
  const existing = new Set(
    db
      .query<{ sql: string }, []>("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL")
      .all()
      .map((row) => row.sql),
  );
  for (const table of layout)
    for (const statement of [table.create, ...table.indexes])
      if (!existing.has(statement)) throw Error("Incompatible Prompt Studio SQLite schema for " + table.name);
}
export function initialize(db: Database) {
  db.transaction(() => {
    for (const { create, indexes } of layout) {
      db.exec(create);
      for (const index of indexes) db.exec(index);
    }
    db.exec(`PRAGMA application_id=${applicationId}; PRAGMA user_version=${version}`);
  }).immediate();
}
