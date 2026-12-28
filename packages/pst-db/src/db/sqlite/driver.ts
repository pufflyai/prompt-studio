import type { Database, SQLQueryBindings } from "bun:sqlite";
import { type ExtractTablesWithRelations, fillPlaceholders, type Query } from "drizzle-orm";
import {
  PgDatabase,
  PgPreparedQuery,
  PgSession,
  PgTransaction,
  type PreparedQueryConfig,
  type SelectedFieldsOrdered,
} from "drizzle-orm/pg-core";
import { PgRemoteSession } from "drizzle-orm/pg-proxy";
import type { PgliteQueryResultHKT } from "drizzle-orm/pglite";
import type * as schema from "../schemas.pg";
import { SqliteDialect } from "./dialect";

type Schema = typeof schema;
type Tables = ExtractTablesWithRelations<Schema>;
const dialect = new SqliteDialect();
const handles = new WeakMap<object, Session>();
export function sqliteRead<T>(connection: object, read: (sqlite: Database) => T) {
  const session = handles.get(connection);
  if (!session) throw Error("Expected SQLite session");
  return session.queue.run(() => read(session.database));
}
export const isSqlite = (db: object) => handles.has(db);

function binding(value: unknown): SQLQueryBindings {
  if (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "bigint" ||
    value instanceof Uint8Array
  )
    return value;
  if (typeof value === "boolean") return Number(value);
  if (value instanceof Date) return value.toISOString();
  throw Error("Unsupported SQLite parameter");
}

function decodeColumns(rows: unknown[][], columns: number[], decode: (value: unknown) => unknown) {
  for (const i of columns) for (const row of rows) if (row[i] !== null) row[i] = decode(row[i]);
}

class Queue {
  private tail = Promise.resolve();
  private closed = false;
  run<T>(job: () => T | Promise<T>): Promise<T> {
    if (this.closed) return Promise.reject(Error("SQLite session closed"));
    const next = this.tail.then(job);
    this.tail = next.then(
      () => {},
      () => {},
    );
    return next;
  }
  finish() {
    this.closed = true;
    return this.tail;
  }
}

class Transaction extends PgTransaction<PgliteQueryResultHKT, Schema, Tables> {
  constructor(private owner: Session) {
    super(dialect, owner, undefined);
    handles.set(this, owner);
  }
  override transaction<T>(job: (tx: Transaction) => Promise<T>) {
    return this.owner.transaction(job);
  }
}

class Session extends PgSession<PgliteQueryResultHKT, Schema, Tables> {
  readonly queue = new Queue();
  constructor(
    readonly database: Database,
    private depth = 0,
  ) {
    super(dialect);
  }

  override prepareQuery<T extends PreparedQueryConfig>(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    name: string | undefined,
    arrayMode: boolean,
    mapper?: (rows: unknown[][]) => T["execute"],
  ) {
    const { database, queue } = this;
    if (!fields && !mapper) {
      return new (class extends PgPreparedQuery<T> {
        override execute(variables = {}) {
          return queue.run(() => {
            const statement = database.query(query.sql);
            const params = fillPlaceholders(query.params, variables).map(binding);
            if (!statement.columnNames.length)
              return { rows: [], fields: [], affectedRows: statement.run(...params).changes };
            const rows = statement.all(...params);
            return { rows, fields: [], affectedRows: rows.length };
          });
        }
      })(query, undefined, undefined);
    }
    // Drizzle's result mapper handles joined rows, column codecs and aliases.
    const arrays =
      fields?.flatMap(({ field }, i) => ("dataType" in field && field.dataType === "array" ? [i] : [])) ?? [];
    const booleans =
      fields?.flatMap(({ field }, i) => ("dataType" in field && field.dataType === "boolean" ? [i] : [])) ?? [];
    const session = new PgRemoteSession(
      (sql, params) =>
        queue.run(() => {
          const rows: unknown[][] = database.query(sql).values(...params.map(binding));
          decodeColumns(rows, arrays, (value) => JSON.parse(String(value)));
          decodeColumns(rows, booleans, Boolean);
          return { rows };
        }),
      dialect,
      undefined,
    );
    return session.prepareQuery<T>(query, fields, name, arrayMode, mapper);
  }

  override transaction<T>(job: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.queue.run(async () => {
      const nested = this.depth > 0;
      const name = `nested_${this.depth}`;
      const child = new Session(this.database, this.depth + 1);
      this.database.exec(nested ? `SAVEPOINT ${name}` : "BEGIN IMMEDIATE");
      try {
        const result = await job(new Transaction(child));
        await child.queue.finish();
        this.database.exec(nested ? `RELEASE ${name}` : "COMMIT");
        return result;
      } catch (error) {
        await child.queue.finish();
        this.database.exec(nested ? `ROLLBACK TO ${name}; RELEASE ${name}` : "ROLLBACK");
        throw error;
      }
    });
  }
}

export function client(database: Database) {
  const session = new Session(database);
  const db = new PgDatabase<PgliteQueryResultHKT, Schema>(dialect, session, undefined);
  handles.set(db, session);
  return { db, drain: () => session.queue.finish() };
}
