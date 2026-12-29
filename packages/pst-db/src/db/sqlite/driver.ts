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
import { currentRuntimeOperationOrigin } from "pst-diagnostics";
import type { QueryResult } from "../client";
import { createDatabaseAdmission } from "../database-admission";
import { observeStatement } from "../query-operation";
import type * as schema from "../schemas.pg";
import { SqliteDialect } from "./dialect";
import type { Connection, Request, Response } from "./requests";

type Schema = typeof schema;
type Tables = ExtractTablesWithRelations<Schema>;
const dialect = new SqliteDialect();
const handles = new WeakMap<object, Session>();
export function sqliteRead<T>(connection: object, read: (sqlite: Database) => T) {
  const session = handles.get(connection);
  if (!session) throw Error("Expected SQLite session");
  const local = session.connection.local;
  if (!local) throw Error("Direct SQLite access requires an offline connection");
  return session.queue.run(() => read(local));
}
export function sqliteRequest<T extends Request>(connection: object, request: T): Promise<Response<T>> {
  const session = handles.get(connection);
  if (!session) throw Error("Expected SQLite session");
  return session.queue.run(() => session.connection.send(request));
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

function sessionQueue(nested: boolean) {
  const admission = createDatabaseAdmission({ closedMessage: "SQLite session closed" });
  return {
    run<T>(job: () => T | Promise<T>): Promise<T> {
      const owner = nested ? undefined : currentRuntimeOperationOrigin()?.extensionId;
      return admission.run(owner, async () => job());
    },
    finish: admission.close,
  };
}

class Transaction extends PgTransaction<QueryResult, Schema, Tables> {
  constructor(private owner: Session) {
    super(dialect, owner, undefined);
    handles.set(this, owner);
  }
  override transaction<T>(job: (tx: Transaction) => Promise<T>) {
    return this.owner.transaction(job);
  }
}

class Session extends PgSession<QueryResult, Schema, Tables> {
  readonly queue: ReturnType<typeof sessionQueue>;
  constructor(
    readonly connection: Connection,
    private depth = 0,
  ) {
    super(dialect);
    this.queue = sessionQueue(depth > 0);
    if (depth === 1)
      this.connection = {
        local: connection.local,
        send: <T extends Request>(request: T) => connection.send<T>({ ...request, transaction: true }),
      };
  }

  override prepareQuery<T extends PreparedQueryConfig>(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    name: string | undefined,
    arrayMode: boolean,
    mapper?: (rows: unknown[][]) => T["execute"],
  ) {
    const { connection, queue } = this;
    if (!fields && !mapper) {
      return new (class extends PgPreparedQuery<T> {
        override execute(variables = {}) {
          return observeStatement(query.sql, () =>
            queue.run(() => {
              return connection.send({
                type: "execute",
                sql: query.sql,
                params: fillPlaceholders(query.params, variables).map(binding),
              });
            }),
          );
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
        observeStatement(sql, () =>
          queue.run(async () => {
            const rows = await connection.send({ type: "values", sql, params: params.map(binding) });
            decodeColumns(rows, arrays, (value) => JSON.parse(String(value)));
            decodeColumns(rows, booleans, Boolean);
            return { rows };
          }),
        ),
      dialect,
      undefined,
    );
    return session.prepareQuery<T>(query, fields, name, arrayMode, mapper);
  }

  override transaction<T>(job: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.queue.run(async () => {
      const control = (sql: string) =>
        this.connection.send({ type: "control", sql, transaction: sql !== "BEGIN IMMEDIATE" });
      const nested = this.depth > 0;
      const name = `nested_${this.depth}`;
      const child = new Session(this.connection, this.depth + 1);
      await control(nested ? `SAVEPOINT ${name}` : "BEGIN IMMEDIATE");
      try {
        const result = await job(new Transaction(child));
        await child.queue.finish();
        await control(nested ? `RELEASE ${name}` : "COMMIT");
        return result;
      } catch (error) {
        await child.queue.finish();
        await control(nested ? `ROLLBACK TO ${name}; RELEASE ${name}` : "ROLLBACK");
        throw error;
      }
    });
  }
}

export function client(connection: Connection) {
  const session = new Session(connection);
  const db = new PgDatabase<QueryResult, Schema>(dialect, session, undefined);
  handles.set(db, session);
  return { db, drain: () => session.queue.finish() };
}
