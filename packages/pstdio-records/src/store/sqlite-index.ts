import { Database, type SQLQueryBindings, type Statement } from "bun:sqlite";
import { canonicalOf } from "../core/identity";
import { bucketOf } from "../core/ids";
import { valueAt } from "../core/paths";
import { indexedMetadataPaths } from "../core/query-shape";
import type { CountQuery, Cursor, RecordState, Schema, WindowQuery, WindowResult } from "../core/types";
import { initializeReadModelState, invalidateReadModels, noteReadModelMutation } from "../read-models/storage-state";
import { decodeStamps, encodeStamps } from "./codec";
import { countMatching, valueBytes } from "./count";
import { DocumentStorage, visibleJson } from "./document-storage";
import { retainLocalItems } from "./local-recovery";
import { writeOutcomes } from "./outcomes";
import { applyPending, readNativeRetainedPending, readPending } from "./pending";
import { explainQuery, windowSql } from "./query";
import { hasReference, type ReferenceTargetQuery, referencePage, referenceTargetPage } from "./ref-query";
import { references } from "./references";
import { ownerOf, readKinds, registerKinds } from "./registry";
import { applyStages, decodeStage } from "./staging";
import {
  BUCKETS,
  type CommitBatch,
  defaultMeta,
  type Meta,
  type ReferenceQuery,
  type RefRow,
  type StagedEntry,
} from "./types";

export type { CommitBatch, Meta, PendingEntry, RefRow, StagedEntry } from "./types";
export { BUCKETS, defaultMeta } from "./types";

interface ItemRow {
  id: string;
  owner: string;
  kind: string;
  val: string;
  canon: string | null;
  stamps: Uint8Array;
  texts: Uint8Array | string | null;
  rev: number;
  del: number;
  vdel: number;
}

const fromRow = (row: ItemRow, documents: DocumentStorage) => {
  const record: RecordState = {
    id: row.id,
    kind: row.kind,
    ...documents.restore(row),
    stamps: decodeStamps(row.stamps),
    rev: row.rev,
    deleted: !!row.del,
    vdeleted: !!row.vdel,
  };
  return record;
};

/** Durable truth and query indexes share this SQLite file. */
export class SqliteIndex {
  readonly db: Database;
  readonly documents: DocumentStorage;
  readonly schema: Schema = {};
  private statements = new Map<string, Statement>();

  constructor(path: string, schema: Schema) {
    this.db = new Database(path, { create: true });
    try {
      // Set before WAL so new spaces fit more structured values without overflow pages.
      // Existing spaces retain their page size without a rewrite.
      this.db.exec("PRAGMA page_size=8192; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON");
      this.db.exec("PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536; PRAGMA mmap_size=268435456");
      this.documents = new DocumentStorage(path, this.db);
      this.db.transaction(() => {
        this.migrate();
        this.documents.initialize();
        initializeReadModelState(this.db);
        Object.assign(this.schema, readKinds(this.db));
        this.registerKinds(schema);
      })();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  private stmt(sql: string) {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      // Even a single-ID lookup can provide arbitrarily many distinct field paths.
      if (this.statements.size >= 128) {
        const oldest = this.statements.keys().next().value!;
        this.statements.get(oldest)!.finalize();
        this.statements.delete(oldest);
      }
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pending (n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, save TEXT NOT NULL, batch INTEGER);
      CREATE TABLE IF NOT EXISTS outcomes (n INTEGER PRIMARY KEY AUTOINCREMENT, save TEXT UNIQUE NOT NULL, status TEXT NOT NULL, detail TEXT, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS refs (src TEXT NOT NULL, role TEXT NOT NULL, dst TEXT NOT NULL, PRIMARY KEY (src, role, dst)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS refs_in ON refs (dst, role, src);
      CREATE TABLE IF NOT EXISTS kinds (kind TEXT PRIMARY KEY, def TEXT NOT NULL, indexes TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS staged (owner TEXT NOT NULL, operation TEXT NOT NULL, expected TEXT NOT NULL, cancelled INTEGER, at INTEGER NOT NULL, PRIMARY KEY (owner, operation));
      CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, val TEXT NOT NULL, canon TEXT, stamps BLOB NOT NULL, texts BLOB, rev INTEGER NOT NULL, del INTEGER NOT NULL, vdel INTEGER NOT NULL, bkt INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS items_kind ON items (kind, id) WHERE vdel = 0;
      CREATE INDEX IF NOT EXISTS items_owner ON items (owner) WHERE vdel = 0;
      CREATE INDEX IF NOT EXISTS items_bkt ON items (bkt);
    `);
  }

  registerKinds(declarations: Schema) {
    const changed = Object.fromEntries(
      Object.entries(declarations).filter(
        ([kind, definition]) => JSON.stringify(this.schema[kind]) !== JSON.stringify(definition),
      ),
    );
    if (!Object.keys(changed).length) return;
    this.db.transaction(() => {
      invalidateReadModels(this.db, Object.keys(changed));
      registerKinds(this.db, changed);
      for (const [kind, definition] of Object.entries(changed)) {
        // Change the projection and its indexes atomically, never during an unchanged open or query.
        const paths = JSON.stringify(indexedMetadataPaths(definition));
        if (paths !== JSON.stringify(indexedMetadataPaths(this.schema[kind])))
          this.stmt("UPDATE items SET val=document_index_value(val,texts,?) WHERE kind=? AND typeof(texts)='text'").run(
            paths,
            kind,
          );
        const rows = this.db.query<{ id: string; val: string; vdel: number }, [string]>(
          `SELECT id, ${visibleJson} AS val, vdel FROM items WHERE kind = ?`,
        );
        for (const row of rows.iterate(kind))
          this.putRefs(row.id, row.vdel ? [] : references(row.id, JSON.parse(row.val), definition));
      }
    })();
    Object.assign(this.schema, readKinds(this.db));
  }

  kindOf(id: string) {
    return (this.stmt("SELECT kind FROM items WHERE id = ?").get(id) as { kind: string } | null)?.kind;
  }

  get(id: string, kind?: string) {
    const row = this.stmt("SELECT * FROM items WHERE id = ?").get(id) as ItemRow | null;
    return row && (!kind || row.kind === kind) ? fromRow(row, this.documents) : undefined;
  }

  getMany(keys: { id: string; kind?: string }[]) {
    const records = new Map<string, RecordState>();
    for (const key of keys) {
      const record = this.get(key.id, key.kind);
      if (record) records.set(key.id, record);
    }
    return records;
  }

  private putRefs(id: string, refs: RefRow[]) {
    this.stmt("DELETE FROM refs WHERE src = ?").run(id);
    for (const ref of refs) this.stmt("INSERT INTO refs VALUES (?, ?, ?)").run(ref.src, ref.role, ref.dst);
  }

  private put(record: RecordState) {
    const owner = ownerOf(record.kind);
    const previous = this.kindOf(record.id);
    if (previous && previous !== record.kind && canonicalOf(this.get(record.id)))
      throw new Error(`Record kind cannot change: ${record.id}`);
    const stored = this.documents.split(record, this.schema[record.kind]);
    this.stmt("INSERT OR REPLACE INTO items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      record.id,
      owner,
      record.kind,
      stored.val,
      stored.canon,
      encodeStamps(record.stamps),
      stored.texts,
      record.rev,
      Number(record.deleted),
      Number(record.vdeleted),
      bucketOf(record.id, BUCKETS),
    );
    this.putRefs(record.id, record.vdeleted ? [] : references(record.id, record.val, this.schema[record.kind]));
  }

  /** Caller owns a transaction or savepoint. */
  apply(batch: CommitBatch) {
    noteReadModelMutation(this.db, batch);
    if (batch.clearBuckets?.length) this.clearBuckets(batch.clearBuckets);
    for (const record of batch.puts ?? []) this.put(record);
    applyStages(this.db, batch);
    retainLocalItems(this.db, this.documents, batch.recoverLocal);
    const removed = applyPending(this.db, batch, this.documents);
    // Native path facts are durable in this same mutation before bounded public receipt eviction.
    writeOutcomes(this.db, batch.outcomes ?? [], this.documents);
    for (const id of removed) this.stmt("DELETE FROM outcomes WHERE save = ? AND status = 'authored'").run(id);
    if (batch.meta)
      this.stmt("INSERT OR REPLACE INTO meta VALUES ('meta', ?)").run(
        JSON.stringify({ ...this.meta(), ...batch.meta }),
      );
  }

  commit(batch: CommitBatch) {
    this.db.transaction(() => this.apply(batch))();
  }

  meta() {
    const row = this.stmt("SELECT v FROM meta WHERE k = 'meta'").get() as { v: string } | null;
    const meta: Meta = { ...defaultMeta(), ...(row ? JSON.parse(row.v) : {}) };
    return meta;
  }

  outcome(save: string) {
    const row = this.stmt("SELECT status, detail FROM outcomes WHERE save = ?").get(save) as {
      status: string;
      detail: string;
    } | null;
    return row ? { status: row.status, detail: this.documents.loadDetail(row.detail) } : undefined;
  }

  hasPending(id: string) {
    return !!this.stmt("SELECT 1 FROM pending WHERE id = ?").get(id);
  }

  pending = () => readPending(this.db, this.documents);
  nativeRetainedPending = (id: string) => readNativeRetainedPending(this.db, id, this.documents);

  staged(owner: string, operation: string) {
    const row = this.stmt("SELECT * FROM staged WHERE owner = ? AND operation = ?").get(owner, operation) as
      | (Omit<StagedEntry, "expected"> & { expected: string })
      | null;
    if (!row) return undefined;
    return decodeStage(row);
  }

  query(query: WindowQuery) {
    const plan = windowSql(query, this.schema[query.kind]);
    const found: Pick<ItemRow, "id" | "val" | "rev">[] = [];
    for (const range of plan.ranges) {
      found.push(
        ...(this.stmt(range.sql).all(
          ...range.params,
          query.limit + 1 - found.length,
          query.after ? 0 : (query.offset ?? 0),
        ) as typeof found),
      );
      if (found.length > query.limit) break;
    }
    const hasMore = found.length > query.limit;
    const rows = found.slice(0, query.limit).map((row) => {
      return { id: row.id, val: JSON.parse(row.val), rev: row.rev };
    });
    const last = rows.at(-1);
    let next: Cursor | null = null;
    if (hasMore && last) {
      const value = query.orderBy && query.orderBy !== "id" ? (valueAt(last.val, query.orderBy) ?? null) : last.id;
      next = [value, last.id];
    }
    const result: WindowResult = { rows, next, at: this.meta().appliedPos };
    if (query.count) result.total = (this.stmt(plan.countSql).get(...plan.filters) as { n: number }).n;
    return result;
  }

  explain(query: WindowQuery) {
    const plan = windowSql(query, this.schema[query.kind]);
    const explain = (sql: string, params: SQLQueryBindings[]) => explainQuery(this.db, sql, params);
    return [
      ...plan.ranges.flatMap((range) =>
        explain(range.sql, [...range.params, query.limit + 1, query.after ? 0 : (query.offset ?? 0)]),
      ),
      ...(query.count ? explain(plan.countSql, plan.filters) : []),
    ];
  }

  refs(id: string, dir: "out" | "in", limit = 100, role?: string, owner?: string) {
    return referencePage(this.db, { id, dir, limit, role, owner }).rows;
  }
  referencePage = (query: ReferenceQuery) => referencePage(this.db, query);
  referenceTargetPage = (query: ReferenceTargetQuery) => referenceTargetPage(this.db, query);
  hasReference = (id: string, dir: "in" | "out" = "in") => hasReference(this.db, id, dir);

  countMatching = (query: CountQuery) => countMatching(this.db, query, this.schema[query.kind]);
  valueBytes = (query: Omit<CountQuery, "groupBy">, field: string) =>
    valueBytes(this.db, query, field, this.schema[query.kind]);

  count(kind?: string) {
    const sql = `SELECT count(*) AS n FROM items WHERE vdel = 0${kind ? " AND kind = ?" : ""}`;
    return (this.stmt(sql).get(...(kind ? [kind] : [])) as { n: number }).n;
  }

  bucket(bucket: number) {
    return (this.stmt("SELECT * FROM items WHERE bkt = ? ORDER BY id").all(bucket) as ItemRow[]).map((row) =>
      fromRow(row, this.documents),
    );
  }

  *scanAll() {
    for (const row of this.db.query<ItemRow, []>("SELECT * FROM items ORDER BY id").iterate())
      yield fromRow(row, this.documents);
  }

  private clearBuckets(buckets: number[]) {
    if (buckets.some((bucket) => !Number.isInteger(bucket) || bucket < 0 || bucket >= BUCKETS))
      throw new Error("Invalid bucket");
    const values = buckets.join(",");
    this.db.exec(
      `DELETE FROM refs WHERE src IN (SELECT id FROM items WHERE bkt IN (${values})); DELETE FROM items WHERE bkt IN (${values})`,
    );
  }

  clearRecords() {
    invalidateReadModels(this.db);
    this.db.exec("DELETE FROM items; DELETE FROM refs");
  }

  checkpoint() {
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    this.documents.collect(true);
  }

  close() {
    this.documents.close();
    for (const statement of this.statements.values()) statement.finalize();
    this.statements.clear();
    this.db.close();
  }
}
