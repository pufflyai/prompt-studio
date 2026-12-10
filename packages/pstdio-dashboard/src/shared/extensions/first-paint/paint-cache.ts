interface Entry {
  id: string;
  authority: string;
  project: string;
  key: string;
  value: unknown;
  bytes: number;
  time: number;
  order: number;
}
interface Limits {
  maxProjects?: number;
  maxBytes?: number;
  maxEntryBytes?: number;
  maxAge?: number;
  now?: () => number;
}
const databaseName = "pstdio.first-paint.v1";
const requestValue = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
const transactionDone = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
    transaction.onerror = () => reject(transaction.error);
  });

/** Display hints only. These values never authorize a command or count as a fresh read. */
export const createPaintCache = (factory: IDBFactory | undefined, authority: string, limits: Limits = {}) => {
  const maxBytes = limits.maxBytes ?? 16 * 1024 * 1024;
  const maxEntryBytes = limits.maxEntryBytes ?? 2 * 1024 * 1024;
  const maxProjects = limits.maxProjects ?? 10;
  const maxAge = limits.maxAge ?? 7 * 24 * 60 * 60 * 1000;
  const now = limits.now ?? Date.now;
  const entries = new Map<string, Entry>();
  const touched = new Set<string>();
  const cleared = new Set<string>();
  let closed = false;
  let order = 0;
  let generation = 0;
  let database: IDBDatabase | undefined;
  let writes = Promise.resolve();
  const id = (project: string, key: string) => JSON.stringify([authority, project, key]);
  const prune = (records: Entry[]) => {
    records.sort((a, b) => b.time - a.time || b.order - a.order);
    const projects = new Set<string>();
    let bytes = 0;
    return records.filter((entry) => {
      if (now() - entry.time > maxAge || entry.bytes > maxEntryBytes) return false;
      const project = JSON.stringify([entry.authority, entry.project]);
      if (!projects.has(project) && projects.size >= maxProjects) return false;
      if (bytes + entry.bytes > maxBytes) return false;
      projects.add(project);
      bytes += entry.bytes;
      return true;
    });
  };
  const trimMemory = () => {
    const keep = new Set(prune([...entries.values()]).map((entry) => entry.id));
    for (const key of entries.keys()) if (!keep.has(key)) entries.delete(key);
  };
  const ready = (async () => {
    if (!factory) return;
    const opening = factory.open(databaseName, 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("entries", { keyPath: "id" });
    const db = await requestValue(opening);
    if (closed) {
      db.close();
      return;
    }
    database = db;
    db.onversionchange = () => db.close();
    const transaction = db.transaction("entries", "readonly");
    const records = (await requestValue(transaction.objectStore("entries").getAll())) as Entry[];
    if (closed) return;
    for (const entry of prune(records)) {
      if (entry.authority === authority && !touched.has(entry.id) && !cleared.has(entry.project))
        entries.set(entry.id, entry);
    }
    trimMemory();
  })().catch(() => {
    database?.close();
    database = undefined;
  });
  const writeChanges = async (changed: Set<string>, projects: Set<string>, values: Entry[]) => {
    await ready;
    if (!database || closed) return;
    const transaction = database.transaction("entries", "readwrite");
    const done = transactionDone(transaction);
    const store = transaction.objectStore("entries");
    // Merge in one transaction so another window's newer cache writes survive.
    const records = (await requestValue(store.getAll())) as Entry[];
    const next = new Map(records.map((entry) => [entry.id, entry]));
    const removedProjects = records.filter((entry) => entry.authority === authority && projects.has(entry.project));
    for (const entry of removedProjects) next.delete(entry.id);
    const acceptedValues = values.filter((entry) => (next.get(entry.id)?.time ?? -1) <= entry.time);
    // A delayed old window must not replace a more recently accepted value from a peer.
    const removedKeys = [...changed].filter((key) => !values.some((entry) => entry.id === key));
    for (const key of removedKeys) next.delete(key);
    for (const entry of acceptedValues) next.set(entry.id, entry);
    const retained = prune([...next.values()]);
    const keep = new Set(retained.map((entry) => entry.id));
    for (const entry of records) if (!keep.has(entry.id)) store.delete(entry.id);
    const written = new Set(acceptedValues.map((entry) => entry.id));
    for (const entry of retained) if (written.has(entry.id)) store.put(entry);
    await done;
  };
  const persist = () => {
    const changed = new Set(touched);
    const projects = new Set(cleared);
    touched.clear();
    cleared.clear();
    const values = [...entries.values()].filter((entry) => changed.has(entry.id));
    writes = writes.then(() => writeChanges(changed, projects, values)).catch(() => undefined);
  };
  const put = (project: string, key: string, value: unknown) => {
    if (closed) return;
    const keyId = id(project, key);
    touched.add(keyId);
    entries.delete(keyId);
    try {
      const json = JSON.stringify(value);
      const bytes = new TextEncoder().encode(JSON.stringify([authority, project, key, value])).byteLength;
      if (json !== undefined && bytes <= maxEntryBytes)
        entries.set(keyId, {
          id: keyId,
          authority,
          project,
          key,
          value: JSON.parse(json),
          bytes,
          time: now(),
          order: ++order,
        });
    } catch {
      /* Non-JSON query values are never retained. */
    }
    trimMemory();
    void ready.then(persist);
  };
  return {
    ready,
    get(project: string, key: string): unknown {
      trimMemory();
      return entries.get(id(project, key))?.value;
    },
    put,
    writer(project: string, key: string) {
      const issued = generation;
      return (value: unknown) => {
        if (issued === generation) put(project, key, value);
      };
    },
    clearProject(project: string) {
      if (closed) return;
      generation++;
      cleared.add(project);
      for (const [key, entry] of entries)
        if (entry.project === project) {
          touched.add(key);
          entries.delete(key);
        }
      void ready.then(persist);
    },
    async flush() {
      await ready;
      persist();
      await writes;
    },
    close() {
      closed = true;
      generation++;
      entries.clear();
      database?.close();
    },
  };
};
export type PaintCache = ReturnType<typeof createPaintCache>;
