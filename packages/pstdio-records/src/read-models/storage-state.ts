import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import type { RecordState } from "../core/types";
import { visibleJson } from "../store/document-storage";
import type { CommitBatch } from "../store/types";
import { ReadModelError } from "./errors";
import { noteReadModelChange } from "./events";
import { modelRelationFenceSql } from "./relation-fence";
import type { ModelSourceRead } from "./relation-types";

const instances = new WeakMap<Database, string>();
type MaterializeResult = "applied" | "deferred" | "failed";
export interface ModelPhasedMaterializer {
  row(record: RecordState, version: number): MaterializeResult;
  finish(read: ModelSourceRead, records: readonly RecordState[], version: number): void;
}
export type ModelMaterializer = ((record: RecordState, version: number) => MaterializeResult) | ModelPhasedMaterializer;
type Materializer = ModelMaterializer;
const materializers = new WeakMap<Database, Map<string, Set<Materializer>>>();

/** Trusted compiled metadata recipes only; no extension function or asynchronous work enters Store. */
export const registerReadModelMaterializer = (db: Database, model: string, materialize: Materializer) => {
  let models = materializers.get(db);
  if (!models) {
    models = new Map();
    materializers.set(db, models);
  }
  let registered = models.get(model);
  if (!registered) {
    registered = new Set();
    models.set(model, registered);
  }
  registered.add(materialize);
  return () => {
    registered.delete(materialize);
    if (!registered.size) models.delete(model);
  };
};

/** Local derived identities/frontiers only. Item and historical value bodies stay with their owners. */
export const initializeReadModelState = (db: Database) => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rm_clock (id INTEGER PRIMARY KEY CHECK(id=1), generation INTEGER NOT NULL);
    INSERT OR IGNORE INTO rm_clock VALUES (1,0);
    CREATE TABLE IF NOT EXISTS rm_models (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL, fingerprint TEXT NOT NULL, definition TEXT NOT NULL,
      ready INTEGER NOT NULL DEFAULT 0, stamp INTEGER NOT NULL DEFAULT 0,
      cursor TEXT NOT NULL DEFAULT '', backfilled INTEGER NOT NULL DEFAULT 0, error TEXT
    );
    CREATE INDEX IF NOT EXISTS rm_models_owner ON rm_models(owner,id);
    CREATE TABLE IF NOT EXISTS rm_heads (
      owner TEXT NOT NULL, bundle TEXT NOT NULL, context TEXT NOT NULL, PRIMARY KEY(owner,bundle)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS rm_sources (
      model TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY(model,kind)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS rm_sources_kind ON rm_sources(kind,model);
    CREATE TABLE IF NOT EXISTS rm_dirty (
      model TEXT NOT NULL, item TEXT NOT NULL, version INTEGER NOT NULL, PRIMARY KEY(model,item)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS rm_resets (model TEXT PRIMARY KEY, version INTEGER NOT NULL);
  `);
};

export interface ReadModelClock {
  instance: string;
  generation: number;
  epoch: number;
  stateId: string | null;
}

const identity = (db: Database) => {
  const row = db.query<{ v: string }, []>("SELECT v FROM meta WHERE k='meta'").get();
  const meta = row ? (JSON.parse(row.v) as { epoch?: number; relayStateId?: string | null }) : {};
  return { epoch: meta.epoch ?? 0, stateId: meta.relayStateId ?? null };
};

export const readModelClock = (db: Database): ReadModelClock => {
  let instance = instances.get(db);
  if (!instance) {
    instance = randomUUID();
    instances.set(db, instance);
  }
  const row = db.query<{ generation: number }, []>("SELECT generation FROM rm_clock WHERE id=1").get();
  if (!row) throw new ReadModelError("model_not_ready", "Read-model storage has not been initialized");
  return { instance, generation: row.generation, ...identity(db) };
};

export const validateReadModelClock = (db: Database, expected: ReadModelClock) => {
  const current = readModelClock(db);
  if (
    current.instance !== expected.instance ||
    current.generation !== expected.generation ||
    current.epoch !== expected.epoch ||
    current.stateId !== expected.stateId
  ) {
    throw new ReadModelError("model_read_stale");
  }
};

const advance = (db: Database) => {
  const row = db
    .query<{ generation: number }, []>("UPDATE rm_clock SET generation=generation+1 WHERE id=1 RETURNING generation")
    .get();
  if (!row || !Number.isSafeInteger(row.generation)) throw new Error("Invalid read-model generation");
  noteReadModelChange(db);
  return row.generation;
};

/** Called inside the source transaction, before old kind/bucket identities disappear. */
export const invalidateReadModels = (db: Database, kinds?: readonly string[]) => {
  const version = advance(db);
  if (kinds) {
    const reset = db.query(`INSERT INTO rm_resets(model,version)
      SELECT model,? FROM rm_sources WHERE kind=?
      ON CONFLICT(model) DO UPDATE SET version=excluded.version`);
    const mark = db.query(
      "UPDATE rm_models SET ready=0,error=NULL WHERE id IN (SELECT model FROM rm_sources WHERE kind=?)",
    );
    for (const kind of new Set(kinds)) {
      reset.run(version, kind);
      mark.run(kind);
    }
  } else {
    db.query(`INSERT INTO rm_resets(model,version) SELECT id,? FROM rm_models WHERE 1
      ON CONFLICT(model) DO UPDATE SET version=excluded.version`).run(version);
    db.query("UPDATE rm_models SET ready=0,error=NULL").run();
  }
  return version;
};

const noteItem = (
  db: Database,
  record: RecordState,
  previous: string | undefined,
  version: number,
  finishes: Set<ModelPhasedMaterializer>,
  related: boolean,
) => {
  const targets = db.query<{ model: string }, [string]>("SELECT model FROM rm_sources WHERE kind=?");
  const queueOne = db.query(`INSERT INTO rm_dirty VALUES(?,?,?)
    ON CONFLICT(model,item) DO UPDATE SET version=excluded.version`);
  const kinds = [...new Set([record.kind, previous])].filter((kind): kind is string => Boolean(kind));
  const active = materializers.get(db);
  const models = new Set(kinds.flatMap((kind) => targets.all(kind).map(({ model }) => model)));
  for (const model of models) {
    const apply = active?.get(model)?.values().next().value;
    if (apply && typeof apply !== "function") finishes.add(apply);
    const result = typeof apply === "function" ? apply(record, version) : (apply?.row(record, version) ?? "deferred");
    if (result === "applied") continue;
    queueOne.run(model, record.id, version);
    db.query(`UPDATE rm_models SET ready=0${result === "failed" ? "" : ",error=NULL"} WHERE id=?`).run(model);
    if (related) db.query(modelRelationFenceSql).run(model, model);
  }
};

/** Trusted synchronous metadata projection only; final-batch related reads share this source transaction. */
export const noteReadModelMutation = (db: Database, batch: CommitBatch) => {
  if (
    !batch.puts?.length &&
    !batch.clearBuckets?.length &&
    batch.meta?.epoch === undefined &&
    batch.meta?.relayStateId === undefined
  )
    return;
  const before = identity(db);
  const epochChanged = batch.meta?.epoch !== undefined && batch.meta.epoch !== before.epoch;
  const stateChanged = batch.meta?.relayStateId !== undefined && batch.meta.relayStateId !== before.stateId;
  if (batch.clearBuckets?.length || epochChanged) {
    invalidateReadModels(db);
    return;
  }
  if (!batch.puts?.length && !stateChanged) return;
  const version = advance(db);
  // Ordinary replicas without installed models still advance the read clock, with no per-item work.
  if (!db.query("SELECT 1 FROM rm_sources LIMIT 1").get()) return;
  const oldKind = db.query<{ kind: string }, [string]>("SELECT kind FROM items WHERE id=?");
  const final = new Map((batch.puts ?? []).map((record) => [record.id, record]));
  const finishes = new Set<ModelPhasedMaterializer>();
  const related = !!db.query("SELECT 1 FROM sqlite_master WHERE name='rm_related' AND type='table'").get();
  for (const record of final.values()) noteItem(db, record, oldKind.get(record.id)?.kind, version, finishes, related);
  const read: ModelSourceRead = (id) => {
    const record = final.get(id);
    if (record) return { id, kind: record.kind, val: record.val, vdel: record.vdeleted ? 1 : 0 };
    return db
      .query(`SELECT id,kind,${visibleJson} AS val,vdel FROM items WHERE id=?`)
      .get(id) as ReturnType<ModelSourceRead>;
  };
  for (const apply of finishes) apply.finish(read, [...final.values()], version);
};
