import type { PGlite } from "@electric-sql/pglite";
import { query as templateQuery } from "@electric-sql/pglite/template";

/** PGlite reads a statement's parameter count as a signed 16-bit integer (ADR 0176). */
export const pgliteParameterLimit = 32_767;

export class DatabaseParameterLimitError extends Error {
  constructor(count: number) {
    super(`A database statement binds ${count} parameters; the limit is ${pgliteParameterLimit}`);
    this.name = "DatabaseParameterLimitError";
  }
}

const limitQueries = <Database extends Pick<PGlite, "query" | "sql">>(database: Database) => {
  const query = database.query;
  database.query = function (this: Database, ...args: Parameters<typeof query>) {
    const count = args[1]?.length ?? 0;
    if (count > pgliteParameterLimit) return Promise.reject(new DatabaseParameterLimitError(count));
    return query.apply(this, args);
  } as typeof query;
  // A transaction's template tag bypasses its query method, so it goes through the limited one.
  database.sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const { query: text, params } = templateQuery(strings, ...values);
    return database.query(text, params);
  }) as typeof database.sql;
  return database;
};

/** A larger statement desynchronizes the connection: every later read then returns no rows. */
export const limitPgliteParameters = (database: PGlite) => {
  limitQueries(database);
  const transaction = database.transaction;
  database.transaction = function (this: PGlite, callback: Parameters<typeof transaction>[0]) {
    return transaction.call(this, (handle) => callback(limitQueries(handle)));
  } as typeof transaction;
  return database;
};
