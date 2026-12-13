import { Database, type SQLQueryBindings, type Statement } from "bun:sqlite";
import { canonicalOf } from "../core/identity";
import { bucketOf } from "../core/ids";
import { valueAt } from "../core/paths";
import type { CountQuery, Cursor, RecordState, Schema, WindowQuery, WindowResult } from "../core/types";
import { initializeReadModelState, invalidateReadModels, noteReadModelMutation } from "../read-models/storage-state";
import { decodeStagedEntry, decodeStamps, decodeTexts, encodeStamps, encodeTexts } from "./codec";
import { countMatching, valueBytes } from "./count";
import { removedPendingIds, writeOutcomes } from "./outcomes";
import { windowSql } from "./query";
import { hasReference, type ReferenceTargetQuery, referencePage, referenceTargetPage } from "./ref-query";
import { references } from "./references";
import { ownerOf, readKinds, registerKinds } from "./registry";
import {
  BUCKETS,
  type CommitBatch,
  defaultMeta,
  type Meta,
  type PendingEntry,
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
  texts: Uint8Array | null;
  rev: number;
  del: number;
  vdel: number;
}

const fromRow = (row: ItemRow) => {
  const record: RecordState = {
    id: row.id,
    kind: row.kind,
    val: JSON.parse(row.val),
    canon: row.canon ? JSON.parse(row.canon) : null,
    stamps: decodeStamps(row.stamps),
    texts: decodeTexts(row.texts),
    rev: row.rev,
    deleted: !!row.del,
    vdeleted: !!row.vdel,
  };
  return record;
};

/** Durable truth and query indexes share this SQLite file. */
export class SqliteIndex {
  readonly db: Database;
  readonly schema: Schema = {};
  private statements = new Map<string, Statement>();

  constructor(path: string, schema: Schema) {
    this.db = new Database(path, { create: true });
    try {
      this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON");
      this.db.exec("PRAGMA temp_store=MEMORY; PRAGMA cache_size=-65536; PRAGMA mmap_size=268435456");
      this.db.transaction(() => {
        this.migrate();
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
        const rows = this.db.query<{ id: string; val: string; vdel: number }, [string]>(
          "SELECT id, val, vdel FROM items WHERE kind = ?",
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
    return row && (!kind || row.kind === kind) ? fromRow(row) : undefined;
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
    this.stmt("INSERT OR REPLACE INTO items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
      record.id,
      owner,
      record.kind,
      JSON.stringify(record.val),
      record.canon ? JSON.stringify(record.canon) : null,
      encodeStamps(record.stamps),
      encodeTexts(record.texts),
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
    const removed = this.applyPending(batch);
    writeOutcomes(this.db, batch.outcomes ?? []);
    for (const id of removed) this.stmt("DELETE FROM outcomes WHERE save = ? AND status = 'authored'").run(id);
    for (const entry of batch.stagedAdd ?? []) {
      this.stmt("INSERT OR REPLACE INTO staged VALUES (?, ?, ?, ?, ?)").run(
        entry.owner,
        entry.operation,
        JSON.stringify(
          entry.assets || entry.internal
            ? { expected: entry.expected, assets: entry.assets, internal: entry.internal }
            : entry.expected,
        ),
        entry.cancelled ?? null,
        entry.at ?? Date.now(),
      );
    }
    for (const entry of batch.stagedRemove ?? [])
      this.stmt("DELETE FROM staged WHERE owner = ? AND operation = ?").run(entry.owner, entry.operation);
    if (batch.meta)
      this.stmt("INSERT OR REPLACE INTO meta VALUES ('meta', ?)").run(
        JSON.stringify({ ...this.meta(), ...batch.meta }),
      );
  }

  private applyPending(batch: CommitBatch) {
    const replaced = batch.pendingReplace ? removedPendingIds(this.pending(), batch.pendingReplace) : [];
    if (batch.pendingReplace) {
      this.stmt("DELETE FROM pending").run();
      for (const entry of batch.pendingReplace) {
        this.stmt("INSERT INTO pending (id, save, batch) VALUES (?, ?, ?)").run(
          entry.save.id,
          JSON.stringify(entry.save),
          entry.batch,
        );
      }
    }
    for (const save of batch.pendingAdd ?? [])
      this.stmt("INSERT OR IGNORE INTO pending (id, save, batch) VALUES (?, ?, NULL)").run(
        save.id,
        JSON.stringify(save),
      );
    for (const id of batch.pendingRemove ?? []) this.stmt("DELETE FROM pending WHERE id = ?").run(id);
    if (batch.pendingAssign) {
      for (const id of batch.pendingAssign.ids)
        this.stmt("UPDATE pending SET batch = ? WHERE id = ?").run(batch.pendingAssign.counter, id);
    }
    return [...replaced, ...(batch.pendingRemove ?? [])];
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
    return row ? { status: row.status, detail: JSON.parse(row.detail) as unknown } : undefined;
  }

  hasPending(id: string) {
    return !!this.stmt("SELECT 1 FROM pending WHERE id = ?").get(id);
  }

  pending() {
    const rows = this.stmt("SELECT save, batch FROM pending ORDER BY n").all() as {
      save: string;
      batch: number | null;
    }[];
    return rows.map((row) => ({ save: JSON.parse(row.save), batch: row.batch }) as PendingEntry);
  }

  staged(owner: string, operation: string) {
    const row = this.stmt("SELECT * FROM staged WHERE owner = ? AND operation = ?").get(owner, operation) as
      | (Omit<StagedEntry, "expected"> & { expected: string })
      | null;
    return row ? decodeStagedEntry(row) : undefined;
  }

  query(query: WindowQuery) {
    const plan = windowSql(query);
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
    const next: Cursor | null =
      hasMore && last
        ? [query.orderBy && query.orderBy !== "id" ? (valueAt(last.val, query.orderBy) ?? null) : last.id, last.id]
        : null;
    const result: WindowResult = { rows, next, at: this.meta().appliedPos };
    if (query.count) result.total = (this.stmt(plan.countSql).get(...plan.filters) as { n: number }).n;
    return result;
  }

  explain(query: WindowQuery) {
    const plan = windowSql(query);
    const explain = (sql: string, params: SQLQueryBindings[]) =>
      (this.db.query(`EXPLAIN QUERY PLAN ${sql}`).all(...params) as { detail: string }[]).map((row) => row.detail);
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

  countMatching = (query: CountQuery) => countMatching(this.db, query);
  valueBytes = (query: Omit<CountQuery, "groupBy">, field: string) => valueBytes(this.db, query, field);

  count(kind?: string) {
    const sql = `SELECT count(*) AS n FROM items WHERE vdel = 0${kind ? " AND kind = ?" : ""}`;
    return (this.stmt(sql).get(...(kind ? [kind] : [])) as { n: number }).n;
  }

  bucket(bucket: number) {
    return (this.stmt("SELECT * FROM items WHERE bkt = ? ORDER BY id").all(bucket) as ItemRow[]).map(fromRow);
  }

  *scanAll() {
    for (const row of this.db.query<ItemRow, []>("SELECT * FROM items ORDER BY id").iterate()) yield fromRow(row);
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
  }

  close() {
    for (const statement of this.statements.values()) statement.finalize();
    this.statements.clear();
    this.db.close();
  }
}
