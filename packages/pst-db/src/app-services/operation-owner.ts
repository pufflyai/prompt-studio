import { AsyncLocalStorage } from "node:async_hooks";
import type { SqliteDbClient } from "../db/connection.sqlite";

interface OperationOwner {
  closed: boolean;
  pending: Map<string, Promise<void>>;
}
const owners = new WeakMap<object, OperationOwner>();
interface OperationAdmission {
  owner: OperationOwner;
  key: string;
  active: boolean;
  parent?: OperationAdmission;
}
const context = new AsyncLocalStorage<OperationAdmission>();
const ownerFor = (db: SqliteDbClient) => {
  let owner = owners.get(db);
  if (!owner) {
    owner = { closed: false, pending: new Map() };
    owners.set(db, owner);
  }
  return owner;
};

/** Async preparation owns its complete callback; SQLite transactions themselves remain synchronous. */
export const withSqliteAppOperation = async <T>(db: SqliteDbClient, key: string, run: () => T | Promise<T>) => {
  const owner = ownerFor(db);
  const parent = context.getStore();
  const activeParent = parent?.owner === owner && parent.active ? parent : undefined;
  if (owner.closed && !activeParent) throw new Error("SQLite app services are closing");
  // The API owns removal through byte cleanup, while its DB callback reuses these same gates.
  for (let ancestor = activeParent; ancestor?.active; ancestor = ancestor.parent)
    if (ancestor.key === key) return await run();
  const previous = owner.pending.get(key) ?? Promise.resolve();
  const done = Promise.withResolvers<void>();
  owner.pending.set(key, done.promise);
  await previous;
  const admission = { owner, key, active: true, parent: activeParent };
  try {
    return await context.run(admission, run);
  } finally {
    admission.active = false;
    done.resolve();
    if (owner.pending.get(key) === done.promise) owner.pending.delete(key);
  }
};

/** The composition closes Records and app.db only after this complete source/file work drains. */
export const closeSqliteAppOperations = async (db: SqliteDbClient) => {
  const owner = ownerFor(db);
  owner.closed = true;
  while (owner.pending.size) await Promise.all([...owner.pending.values()]);
};
