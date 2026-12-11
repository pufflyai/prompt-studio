import type { SqliteDbClient } from "../db/connection.sqlite";

const owners = new WeakMap<object, Map<string, Promise<void>>>();

// Filesystem callbacks are async; serialize a file's mutations without holding SQLite across an await.
export const withSqliteFile = async <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) => {
  let files = owners.get(db);
  if (!files) {
    files = new Map();
    owners.set(db, files);
  }
  const previous = files.get(id) ?? Promise.resolve();
  const done = Promise.withResolvers<void>();
  files.set(id, done.promise);
  await previous;
  try {
    return await run();
  } finally {
    done.resolve();
    if (files.get(id) === done.promise) files.delete(id);
  }
};
