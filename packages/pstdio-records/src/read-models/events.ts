import type { Database } from "bun:sqlite";

interface ModelEvents {
  generation: number;
  scheduled: boolean;
  listeners: Set<(error?: unknown) => void>;
}
const hubs = new WeakMap<Database, ModelEvents>();
const generation = (db: Database) =>
  db.query<{ generation: number }, []>("SELECT generation FROM rm_clock WHERE id=1").get()!.generation;

export const onReadModelChange = (db: Database, listener: (error?: unknown) => void) => {
  let hub = hubs.get(db);
  if (!hub) {
    hub = { generation: generation(db), scheduled: false, listeners: new Set() };
    hubs.set(db, hub);
  }
  hub.listeners.add(listener);
  return () => hub.listeners.delete(listener);
};

/** Store's group drain is already queued; readers additionally await durable() before delivery. */
export const noteReadModelChange = (db: Database) => {
  const hub = hubs.get(db);
  if (!hub?.listeners.size || hub.scheduled) return;
  hub.scheduled = true;
  queueMicrotask(() => {
    hub.scheduled = false;
    if (!hub.listeners.size) return;
    let error: unknown;
    try {
      const current = generation(db);
      if (current === hub.generation) return;
      hub.generation = current;
    } catch (failure) {
      error = failure;
    }
    for (const listener of hub.listeners) listener(error);
  });
};

/** The controller owns this disposer set and closes it before its Store. */
export const ownReadModelChange = (db: Database, owned: Set<() => void>, listener: (error?: unknown) => void) => {
  const unsubscribe = onReadModelChange(db, listener);
  const stop = () => {
    unsubscribe();
    owned.delete(stop);
  };
  owned.add(stop);
  return stop;
};
