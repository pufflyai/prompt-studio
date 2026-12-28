import type { Database } from "bun:sqlite";
import {
  commitCurrentBatch,
  compileOrderedGroup,
  type GroupCommit,
  type OrderedOperation,
  type OrderedRecord,
  observeOrderedRecord,
  orderedBody,
  orderedProjection,
  projectBoundedOrderedOperation,
} from "pst-sync/records";
import {
  type Asset,
  fingerprint,
  type Json,
  jsonSchema,
  type Scope,
  type StorageCurrentGroup,
  type StorageSaveOutcome,
  storageLimits,
} from "pst-sync-contracts";
import { dependencies, orderedStream } from "./ordered-sync";
import { checkGroups, openOwner } from "./owner";
import { assetsFor, decision, track } from "./pending";

interface Slice {
  position: string;
  group: string;
  fields: Json;
}

interface Options {
  path: string;
  scope: Scope;
  layout: string;
  upgradeFrom?: string;
  project: (value: Json, id: string) => Slice | undefined;
  verifyComplete: (assets: Asset[]) => Promise<void>;
}

interface Cursor {
  group?: string;
  revision: string;
  position: string;
  id: string;
}

const key = (value: string) => {
  if (!value || value.includes("\0") || Buffer.from(value).toString() !== value) throw Error("Invalid SQLite key");
  return value;
};
const bounded = (limit: number) => {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > storageLimits.queryLimit) throw Error("Invalid page limit");
  return limit;
};

function projectionWriter(db: Database, project: Options["project"]) {
  const replace = db.query(
    "INSERT INTO projection VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET position=excluded.position,category=excluded.category,fields=excluded.fields",
  );
  const forget = db.query("DELETE FROM projection WHERE id=?");
  const publish = (record: OrderedRecord) => {
    const id = key(record.recordId);
    const row = record.deleted ? undefined : project(orderedBody(record).value, id);
    if (row) replace.run(id, key(row.position), key(row.group), JSON.stringify(jsonSchema.parse(row.fields)));
    else forget.run(id);
  };

  return publish;
}

// Rebuilding an experimental layout is an explicit offline operation. Readers see
// either the previous complete layout or the next one.
function rebuild(db: Database, project: Options["project"]) {
  const publish = projectionWriter(db, project);
  db.exec("DELETE FROM projection");
  const page = db.query<{ body: string; id: string }, [string]>(
    "SELECT id,body FROM records WHERE id>? ORDER BY id LIMIT 100",
  );
  let after = "";
  for (;;) {
    const rows = page.all(after);
    if (!rows.length) return;
    for (const row of rows) publish(JSON.parse(row.body) as OrderedRecord);
    after = rows.at(-1)!.id;
  }
}

const outcome = (pending: boolean) => ({ state: pending ? ("pending" as const) : ("refused" as const) });

function copyStructured(input: GroupCommit) {
  const group = structuredClone(input);
  if (group.edits.some((edit) => edit.text || edit.shared?.some((change) => change.kind.startsWith("text."))))
    throw Error("Collaborative text requires file storage");
  return group;
}

// A redundant edit has no path stamps. If it is allowed to outlive a
// speculative creation, the receiver could manufacture a null-valued record.
function checkCreation(operation: OrderedOperation, current: ReadonlyMap<string, OrderedRecord>) {
  for (const edit of operation.edits) {
    if (edit.changes.length || edit.deleted === true) continue;
    const record = current.get(edit.recordId);
    if (record?.lifetime === "initial" && record.stamps[""]?.startsWith('["pending",'))
      throw Error("Empty edit on an unconfirmed creation");
  }
}

function readers(db: Database, revision: () => string) {
  const page = db.transaction((limit: number, after?: Cursor, group?: string) => {
    const at = revision();
    if (after && (after.revision !== at || after.group !== group)) throw Error("Page cursor is stale");
    const filter = group === undefined ? "" : " AND category=?";
    const rows = db
      .query<{ id: string; position: string; fields: string }, (string | number)[]>(
        `SELECT id,position,fields FROM projection WHERE (position,id)>(?,?)${filter} ORDER BY position,id LIMIT ?`,
      )
      .all(after?.position ?? "", after?.id ?? "", ...(group === undefined ? [] : [key(group)]), bounded(limit) + 1);
    const last = rows[limit - 1];
    const next = rows.length > limit ? { position: last.position, id: last.id, revision: at, group } : undefined;
    return {
      revision: at,
      next,
      rows: rows.slice(0, limit).map((r) => ({ id: r.id, fields: JSON.parse(r.fields) as Json })),
      groups: db
        .query<{ group: string; count: number }, []>(
          "SELECT category AS [group],total AS count FROM counts ORDER BY category",
        )
        .all(),
    };
  });
  const pending = (limit: number) =>
    db
      .query<{ envelope: string }, [number]>(
        "SELECT envelope FROM operations WHERE envelope IS NOT NULL ORDER BY seq LIMIT ?",
      )
      .all(bounded(limit))
      .map((r) => JSON.parse(r.envelope) as OrderedOperation);
  return { page, pending };
}

// Internal disk trial for structured records. It never opens the application's PGlite home.
export function openRecordStore({ path, scope, layout, upgradeFrom, project, verifyComplete }: Options) {
  const db = openOwner(path, scope, layout, upgradeFrom, (db) => rebuild(db, project));
  const generation = db.query<{ revision: string; layout: string }, []>(
    "SELECT incarnation||':'||revision AS revision,layout FROM owner WHERE singleton=1",
  );
  const revision = () => {
    const owner = generation.get();
    if (owner?.layout !== layout) throw Error("Stale projection layout");
    return owner.revision;
  };
  const lookup = db.query<{ body: string }, [string]>("SELECT body FROM records WHERE id=?");
  const get = (id: string) => {
    const row = lookup.get(key(id));
    return row ? (JSON.parse(row.body) as OrderedRecord) : undefined;
  };
  const read = async (id: string) => {
    const record = get(id);
    if (record) return orderedProjection(record);
    return {
      recordId: id,
      exists: false,
      deleted: false,
      value: null,
      asset: null,
      shared: null,
      revision: await observeOrderedRecord(undefined),
    };
  };
  const seen = db.query<{ request: string; envelope: string | null }, [string]>(
    "SELECT request,envelope FROM operations WHERE id=?",
  );
  const remember = db.query("INSERT INTO operations(id,request,envelope) VALUES(?,?,?)");
  const save = db.query("INSERT INTO records VALUES(?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body");
  const publish = projectionWriter(db, project);
  const replace = (id: string, record: OrderedRecord | undefined) => {
    if (!record) {
      db.run("DELETE FROM projection WHERE id=?", [id]);
      db.run("DELETE FROM records WHERE id=?", [id]);
      return;
    }
    save.run(key(record.recordId), JSON.stringify(record));
    publish(record);
  };
  const finish = () => {
    checkGroups(db);
    db.run("UPDATE owner SET revision=revision+1");
  };
  const prepare = db.transaction((group: GroupCommit) => {
    const current = new Map<string, OrderedRecord>();
    const source = new Map<string, string | undefined>();
    const prior = seen.get(key(group.operationId));
    if (!prior)
      for (const { recordId } of group.edits) {
        const body = lookup.get(key(recordId))?.body;
        source.set(recordId, body);
        if (body) current.set(recordId, JSON.parse(body) as OrderedRecord);
      }
    return { prior, settled: decision(db, group.operationId), current, source, at: revision() };
  });
  const changed = (input: ReturnType<typeof prepare>, id: string) => {
    if (input.at === revision()) return false;
    if (seen.get(id) || decision(db, id)) return true;
    for (const [recordId, body] of input.source) if (lookup.get(recordId)?.body !== body) return true;
    return false;
  };
  // Never hold the write lock across async asset verification or envelope compilation.
  const persist = db.transaction(
    (
      snapshot: ReturnType<typeof prepare>,
      request: string,
      operation: OrderedOperation,
      records: OrderedRecord[],
      requireRevision: boolean,
    ) => {
      if (requireRevision && snapshot.at !== revision()) return false;
      if (changed(snapshot, operation.operationId)) return false;
      remember.run(operation.operationId, request, records.length ? JSON.stringify(operation) : null);
      if (records.length) track(db, operation);
      for (const record of records) replace(record.recordId, record);
      finish();
      return true;
    },
  );
  const previousResult = (snapshot: ReturnType<typeof prepare>, request: string) => {
    const { prior, settled } = snapshot;
    if (!prior) throw Error("Operation identity already settled remotely");
    if (prior.request !== request) throw Error("Operation identity reused with changed payload");
    return settled ? { state: settled.state } : outcome(prior.envelope !== null);
  };
  const race = new Error("Owner changed while comparing revisions");
  const observers = new Set<(ids: string[]) => void>();
  const watch = (receive: (ids: string[]) => void) => {
    observers.add(receive);
    return () => observers.delete(receive);
  };
  const notify = (records: OrderedRecord[]) => {
    if (!records.length) return;
    for (const receive of [...observers]) {
      try {
        receive(records.map((row) => row.recordId));
      } catch {
        // A failed consumer cannot revoke a committed operation or prevent
        // delivery to other consumers. Drop it before the next notification.
        observers.delete(receive);
      }
    }
  };
  const saveGroup = async (input: GroupCommit, expectedOwner?: string) => {
    const group = copyStructured(input);
    const request = await fingerprint(jsonSchema.parse(group));
    for (let attempt = 0; attempt < 8; attempt++) {
      const snapshot = prepare(group);
      if (expectedOwner !== undefined && expectedOwner !== snapshot.at) throw race;
      const { prior, current } = snapshot;
      if (prior || snapshot.settled) return previousResult(snapshot, request);
      const operation = await compileOrderedGroup(group, current);
      checkCreation(operation, current);
      const records = await projectBoundedOrderedOperation(current, operation, dependencies(db, operation));
      const assets = assetsFor(records, operation);
      if (assets.length) await verifyComplete(assets);
      if (persist.immediate(snapshot, request, operation, records, expectedOwner !== undefined)) {
        notify(records);
        return outcome(records.length > 0);
      }
    }
    throw Error("Concurrent edits prevented save. Retry with the same operation ID.");
  };
  const commit = (input: GroupCommit) => saveGroup(input);
  // Reserve from a projection only if the owner stayed unchanged, including
  // other record IDs that could have advanced the allocation floor.
  const appendAtRevision = async (group: GroupCommit, at: string) => {
    if (revision() !== at) return false;
    if (group.edits.some((edit) => get(edit.recordId))) throw Error("Record already exists");
    try {
      const result = await saveGroup(group, at);
      if (result.state !== "pending") throw Error("Append was not saved");
      return true;
    } catch (error) {
      if (error === race) return false;
      throw error;
    }
  };
  const lastPosition = () =>
    db.query<{ position: string }, []>("SELECT position FROM projection ORDER BY position DESC,id DESC LIMIT 1").get()
      ?.position;
  const value = (id: string) => {
    const row = get(id);
    return row && !row.deleted ? orderedBody(row).value : undefined;
  };
  const known = (id: string) => {
    const saved = seen.get(key(id));
    const decided = decision(db, id);
    if (decided) return { state: decided.state };
    if (saved) return outcome(saved.envelope !== null);
  };
  const result = (operationId: string, saved: Awaited<ReturnType<typeof commit>>): StorageSaveOutcome => ({
    operationId,
    state: ({ accepted: "synced", pending: "saved-locally", refused: "refused" } as const)[saved.state],
    status: "saved-locally",
  });
  const commands = {
    read,
    watch,
    outcome: async (id: string) => {
      const saved = known(id);
      return saved && result(id, saved);
    },
    commit: async (group: GroupCommit) => result(group.operationId, await commit(group)),
    // Recheck the read snapshot before publishing. SQLite takes the writer
    // lock only after asynchronous comparison and compilation have finished.
    commitIfCurrent: async (input: StorageCurrentGroup) => {
      const captured = structuredClone(input);
      for (let i = 0; i < 8; i++) {
        const at = revision();
        try {
          const answer = await commitCurrentBatch(
            {
              transaction: (run) =>
                run({
                  read,
                  outcome: commands.outcome,
                  commit: async (group) => result(group.operationId, await saveGroup(group, at)),
                }),
            },
            captured,
          );
          if (answer || revision() === at) return answer;
        } catch (error) {
          if (error !== race) throw error;
        }
      }
      throw race;
    },
  };
  const { page, pending } = readers(db, revision);
  const stream = orderedStream({ db, scope: structuredClone(scope), revision, pending, replace, finish });
  let closed = false;
  const close = () => {
    if (!closed) db.close();
    closed = true;
  };
  return {
    read,
    commit,
    commands,
    revision,
    page,
    pending,
    stream,
    close,
    incarnation: db.query<{ incarnation: string }, []>("SELECT incarnation FROM owner WHERE singleton=1").get()!
      .incarnation,
    appendAtRevision,
    lastPosition,
    value,
    [Symbol.dispose]: close,
  };
}
