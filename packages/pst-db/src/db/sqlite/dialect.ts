import { getTableColumns, is, Param, SQL, type SQLChunk, Subquery, sql } from "drizzle-orm";
import { PgColumn, PgDialect } from "drizzle-orm/pg-core";
import { timestampSortKey } from "../schemas/iso-timestamp";

// Keep dialect choices on typed expressions, before parameters are bound.
// The outer SQL node survives Drizzle's single-table column qualification.
const alternatives = new WeakMap<SQL, SQL>();
export function dialectExpression<T>(postgres: SQL<T>, sqlite: SQL) {
  alternatives.set(postgres, sqlite);
  return sql<T>`${postgres}`;
}
export const binaryOrder = dialectExpression(sql`COLLATE "C"`, sql`COLLATE BINARY`);
function sqliteParameter(chunk: Param) {
  if (chunk.value == null || !is(chunk.encoder, PgColumn)) return chunk;
  if (chunk.encoder.dataType === "array") return sql.param(JSON.stringify(chunk.value));
  if (chunk.encoder.getSQLType() === "timestamp with time zone" && typeof chunk.value === "string")
    return sql.param(`${timestampSortKey(chunk.value)}Z`);
  return chunk;
}
function sqliteExpression(query: SQL): SQL {
  const alternative = alternatives.get(query);
  if (alternative) return sqliteExpression(alternative);
  let changed = false;
  function convert(chunk: SQLChunk): SQLChunk {
    if (Array.isArray(chunk)) return chunk.map(convert);
    if (is(chunk, Param)) {
      const mapped = sqliteParameter(chunk);
      if (mapped !== chunk) changed = true;
      return mapped;
    }
    if (is(chunk, Subquery)) {
      const { sql, selectedFields, alias, isWith, usedTables } = chunk._;
      const next = sqliteExpression(sql);
      if (sql === next) return chunk;
      changed = true;
      return new Subquery(next, selectedFields, alias, isWith, usedTables);
    }
    if (!is(chunk, SQL)) return chunk;
    const next = sqliteExpression(chunk);
    if (next !== chunk) changed = true;
    return next;
  }
  const chunks = query.queryChunks.map(convert);
  return changed ? new SQL(chunks) : query;
}

// Reuse the service layer's typed column definitions. Only the query builder
// emits SQL here. The storage engine never sees a PostgreSQL connection.
export class SqliteDialect extends PgDialect {
  override sqlToQuery(query: SQL, source?: "indexes") {
    return super.sqlToQuery(sqliteExpression(query), source);
  }
  override escapeParam() {
    return "?";
  }
  override buildSelectQuery(config: Parameters<PgDialect["buildSelectQuery"]>[0]) {
    // BEGIN IMMEDIATE already reserves the writer for the entire transaction.
    return super.buildSelectQuery({
      ...config,
      lockingClause: undefined,
      limit: config.limit ?? (config.offset ? Number.MAX_SAFE_INTEGER : undefined),
    });
  }
  override buildInsertQuery(config: Parameters<PgDialect["buildInsertQuery"]>[0]) {
    if (!Array.isArray(config.values)) return super.buildInsertQuery(config);
    // SQLite does not accept DEFAULT inside a VALUES tuple.
    const columns = Object.entries(getTableColumns(config.table));
    const values = config.values.map((row) => {
      const result = { ...row };
      for (const [name, column] of columns) {
        const v = result[name];
        if (v !== undefined && !(is(v, Param) && v.value === undefined)) continue;
        if (column.defaultFn || column.onUpdateFn) continue;
        const value = column.default;
        if (value === undefined) result[name] = sql.raw("NULL");
        else result[name] = is(value, SQL) ? value : sql.param(value, column);
      }
      return result;
    });
    return super.buildInsertQuery({ ...config, values });
  }
}
