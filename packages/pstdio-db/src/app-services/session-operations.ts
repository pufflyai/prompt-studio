import type { SqliteDbClient } from "../db/connection.sqlite";

const pending = new WeakMap<object, Map<string, Promise<void>>>();
const withResourceOperation = async <T>(db: SqliteDbClient, key: string, run: () => T | Promise<T>) => {
  let owners = pending.get(db);
  if (!owners) {
    owners = new Map();
    pending.set(db, owners);
  }
  const previous = owners.get(key) ?? Promise.resolve();
  const done = Promise.withResolvers<void>();
  owners.set(key, done.promise);
  await previous;
  try {
    return await run();
  } finally {
    done.resolve();
    if (owners.get(key) === done.promise) owners.delete(key);
  }
};

export const withSessionOperation = <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) =>
  withResourceOperation(db, `session:${id}`, run);
export const withWorkspaceOperation = <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) =>
  withResourceOperation(db, `workspace:${id}`, run);
