import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { ExtractTablesWithRelations, SQL } from "drizzle-orm";
import { BaseSQLiteDatabase, SQLiteAsyncDialect } from "drizzle-orm/sqlite-core";
import { SQLiteProxyTransaction, SQLiteRemoteSession } from "drizzle-orm/sqlite-proxy";
import { currentRuntimeOperationOrigin } from "pst-diagnostics";
import { createDatabaseAdmission } from "../database-admission";
import { observeStatement } from "../query-operation";
import type { Connection, Request, Response } from "./requests";
import type * as schema from "./tables";

type Schema = typeof schema;
type Tables = ExtractTablesWithRelations<Schema>;
const dialect = new SQLiteAsyncDialect();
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

class Transaction extends SQLiteProxyTransaction<Schema, Tables> {
  constructor(
    private owner: Session,
    depth: number,
  ) {
    super("async", dialect, owner, undefined, depth);
    handles.set(this, owner);
  }
  override transaction<T>(job: (tx: SQLiteProxyTransaction<Schema, Tables>) => Promise<T>) {
    return this.owner.transaction(job);
  }
}

class Session extends SQLiteRemoteSession<Schema, Tables> {
  readonly queue: ReturnType<typeof sessionQueue>;
  constructor(
    readonly connection: Connection,
    private depth = 0,
  ) {
    super(
      (sql, params, method) =>
        observeStatement(sql, () =>
          this.queue.run(async () => {
            const values = params.map(binding);
            if (method === "run") {
              await connection.send({ type: "run", sql, params: values, transaction: depth > 0 });
              return { rows: [] };
            }
            const rows = await connection.send({ type: "values", sql, params: values, transaction: depth > 0 });
            return { rows: method === "get" ? rows[0] : rows };
          }),
        ),
      dialect,
      undefined,
    );
    this.queue = sessionQueue(depth > 0);
  }

  // Raw SQL has no Drizzle fields to map. Read named columns directly.
  override run(statement: SQL) {
    const { sql, params } = dialect.sqlToQuery(statement);
    return observeStatement(sql, () =>
      this.queue.run(async () => {
        await this.connection.send({ type: "run", sql, params: params.map(binding), transaction: this.depth > 0 });
        return { rows: [] };
      }),
    );
  }
  override all<T = unknown>(statement: SQL) {
    const { sql, params } = dialect.sqlToQuery(statement);
    return observeStatement(sql, () =>
      this.queue.run(async () => {
        const rows = await this.connection.send({
          type: "all",
          sql,
          params: params.map(binding),
          transaction: this.depth > 0,
        });
        return rows as T[];
      }),
    );
  }
  override async get<T = unknown>(statement: SQL) {
    const [row] = await this.all<T>(statement);
    return row as T;
  }
  override transaction<T>(job: (tx: SQLiteProxyTransaction<Schema, Tables>) => Promise<T>): Promise<T> {
    return this.queue.run(async () => {
      const control = (sql: string) =>
        this.connection.send({ type: "control", sql, transaction: sql !== "BEGIN IMMEDIATE" });
      const nested = this.depth > 0;
      const name = `nested_${this.depth}`;
      const child = new Session(this.connection, this.depth + 1);
      await control(nested ? `SAVEPOINT ${name}` : "BEGIN IMMEDIATE");
      try {
        const tx = new Transaction(child, this.depth + 1);
        const result = await job(tx);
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
  const db = new BaseSQLiteDatabase<"async", import("drizzle-orm/sqlite-proxy").SqliteRemoteResult, Schema>(
    "async",
    dialect,
    session,
    undefined,
  );
  handles.set(db, session);
  return { db, drain: () => session.queue.finish() };
}
