import type { SqliteDbClient } from "../db/connection.sqlite";

const pending = new WeakMap<object, Map<string, Promise<void>>>();
export const withSessionOperation = async <T>(db: SqliteDbClient, id: string, run: () => T | Promise<T>) => {
  let owners = pending.get(db);
  if (!owners) {
    owners = new Map();
    pending.set(db, owners);
  }
  const previous = owners.get(id) ?? Promise.resolve();
  const done = Promise.withResolvers<void>();
  owners.set(id, done.promise);
  await previous;
  try {
    return await run();
  } finally {
    done.resolve();
    if (owners.get(id) === done.promise) owners.delete(id);
  }
};
