import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CountQuery, JsonObject, RecordState, Schema, WindowQuery } from "../core/types";
import type { NativeMetadataType } from "../native/metadata-types";
import { preserveNativeTerminals } from "../native/terminal";
import type { InternalAssetMetadata } from "./asset-metadata-types";
import { assetMetadataPage, retainedAssetDrafts, retainedAssetStages } from "./asset-retention";
import { recoveredItem, recoveryIds, recoveryOwner } from "./local-recovery";
import { acquireWriter } from "./lock";
import { nativeMetadataInventoryPage, nativeMetadataPage } from "./native-metadata";
import { liveOwners } from "./recovery-snapshot";
import type { ReferenceTargetQuery } from "./ref-query";
import { retireLocalOwner } from "./retire-owner";
import { SqliteIndex } from "./sqlite-index";
import type { CommitBatch, ReferenceQuery } from "./types";
import type { createUpgradeJournal } from "./upgrade-journal";

export interface StoreOptions {
  /** Explicit space file. With dir alone, the file is dir/state.db. */
  path?: string;
  dir?: string;
  schema: Schema;
  /** Same-tick commits share one fsync. Call durable() before reporting a save. */
  groupCommit?: boolean;
  upgradeJournal?: ReturnType<typeof createUpgradeJournal>;
  /** Read the previous projection synchronously. Only the returned callback runs after durability. */
  prepareNotification?: (read: StoreReadView, puts: readonly RecordState[]) => (() => void) | undefined;
}

interface CommitGroup {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

export type StoreReadView = Readonly<
  Pick<
    Store,
    | "get"
    | "getMany"
    | "meta"
    | "pending"
    | "outcome"
    | "hasPending"
    | "staged"
    | "bucket"
    | "scanAll"
    | "nativeMetadataPage"
    | "nativeMetadataInventoryPage"
    | "nativeRetainedPending"
  > & {
    schema: Schema;
  }
>;
export interface StorePlan<T> {
  batch: CommitBatch;
  value: T;
}
const thenable = (value: unknown) =>
  value !== null &&
  (typeof value === "object" || typeof value === "function") &&
  "then" in value &&
  typeof value.then === "function";

export const openStore = (options: StoreOptions) => new Store(options);

/** One writer owns this records file. Readers may use independent SQLite connections. */
export class Store {
  readonly opts: StoreOptions & { groupCommit: boolean };
  readonly path: string;
  readonly idx: SqliteIndex;
  private release: () => void;
  private group: CommitGroup | null = null;
  private failure: unknown;
  private closed = false;
  private planning = false;

  constructor(options: StoreOptions) {
    if (!options.path && !options.dir) throw new Error("A records file path is required");
    if (options.path === ":memory:") this.path = ":memory:";
    else {
      const file = resolve(options.path ?? join(options.dir!, "state.db"));
      mkdirSync(dirname(file), { recursive: true });
      this.path = existsSync(file)
        ? realpathSync(file)
        : join(realpathSync(dirname(file)), file.slice(dirname(file).length + 1));
    }
    this.opts = { ...options, groupCommit: options.groupCommit ?? true };
    this.release = this.path === ":memory:" ? () => {} : acquireWriter(this.path);
    try {
      this.idx = new SqliteIndex(this.path, options.schema);
    } catch (error) {
      this.release();
      throw error;
    }
  }

  get schema() {
    return this.idx.schema;
  }
  get = (id: string, kind?: string) => this.idx.get(id, kind);
  getMany = (keys: { id: string; kind?: string }[]) => this.idx.getMany(keys);
  query = (query: WindowQuery) => this.idx.query(query);
  refs = (id: string, dir: "out" | "in", limit?: number, role?: string, owner?: string) =>
    this.idx.refs(id, dir, limit, role, owner);
  /** Physical rows, including tombstones and pending deletes, for offline import verification. */
  storedCount = () => this.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM items").get()!.n;
  count = (kind?: string) => this.idx.count(kind);
  countMatching = (query: CountQuery) => this.idx.countMatching(query);
  // Host link traversal needs only the structured fields. Avoid loading the
  // document graph for every adjacent item when resolving link presentation.
  referenceItem(id: string) {
    const row = this.idx.db
      .query<{ kind: string; val: string }, [string]>("SELECT kind,val FROM items WHERE id=? AND vdel=0")
      .get(id);
    return row ? { id, kind: row.kind, val: JSON.parse(row.val) as JsonObject } : undefined;
  }
  // Admission checks must not open the record's document files.
  liveRevision(id: string) {
    return this.idx.db
      .query<{ kind: string; rev: number }, [string]>("SELECT kind,rev FROM items WHERE id=? AND vdel=0")
      .get(id);
  }
  // Cleanup can check a tombstone without loading the value or its text documents.
  deletion(id: string) {
    const row = this.idx.db.query<{ del: number }, [string]>("SELECT del FROM items WHERE id=? AND vdel=1").get(id);
    if (!row) return undefined;
    return row.del ? ("deleted" as const) : ("pending" as const);
  }
  referencePage = (query: ReferenceQuery) => this.idx.referencePage(query);
  referenceTargetPage = (query: ReferenceTargetQuery) => this.idx.referenceTargetPage(query);
  hasReference = (id: string, dir: "in" | "out" = "in") => this.idx.hasReference(id, dir);
  valueBytes = (query: Omit<CountQuery, "groupBy">, field: string) => this.idx.valueBytes(query, field);
  bucket = (bucket: number) => this.idx.bucket(bucket);
  scanAll = () => this.idx.scanAll();
  meta = () => this.idx.meta();
  pending = () => this.idx.pending();
  nativeRetainedPending = (id: string) => this.idx.nativeRetainedPending(id);
  outcome = (save: string) => this.idx.outcome(save);
  hasPending = (id: string) => this.idx.hasPending(id);
  stagedAssetKeys = () =>
    this.idx.db
      .query<{ owner: string; operation: string }, []>(
        "SELECT owner,operation FROM staged WHERE json_type(expected,'$.assets')='array' AND json_type(expected,'$.internal') IS NULL ORDER BY owner,operation",
      )
      .all();
  staged = (owner: string, operation: string) => this.idx.staged(owner, operation);
  nativeMetadataPage = (type: NativeMetadataType, lookup: string, after?: string) =>
    nativeMetadataPage(this.idx.db, type, lookup, after);
  nativeMetadataInventoryPage = (type: NativeMetadataType, after?: [string, string]) =>
    nativeMetadataInventoryPage(this.idx.db, type, after);
  assetMetadataPage = (type: InternalAssetMetadata["type"], after?: [string, string]) =>
    assetMetadataPage(this.idx.db, type, after);
  recoveryIds = (after = "") => recoveryIds(this.idx.db, after);
  recoveredItem = (id: string) => recoveredItem(this.idx.db, this.idx.documents, id);
  discardRecoveredItem = (id: string) => this.commit({ stagedRemove: [{ owner: recoveryOwner, operation: id }] });
  retainedAssetDrafts = () => retainedAssetDrafts(this.idx.db, this.idx.documents);
  retainedAssetStages = () => retainedAssetStages(this.idx.db);
  kinds = () => structuredClone(this.idx.schema);

  registerKinds(schema: Schema) {
    this.assertMutable();
    this.endGroup();
    this.idx.registerKinds(schema);
  }

  private assertOpen() {
    if (this.closed) throw new Error("Records file is closed");
    if (this.failure) throw this.failure;
  }

  private assertMutable() {
    this.assertOpen();
    if (this.planning) throw new Error("Reentrant records mutation inside a Store plan");
  }

  private readView() {
    const store = this;
    return Object.freeze({
      get: this.get,
      getMany: this.getMany,
      meta: this.meta,
      pending: this.pending,
      nativeRetainedPending: this.nativeRetainedPending,
      outcome: this.outcome,
      hasPending: this.hasPending,
      staged: this.staged,
      nativeMetadataPage: this.nativeMetadataPage,
      nativeMetadataInventoryPage: this.nativeMetadataInventoryPage,
      bucket: this.bucket,
      scanAll: this.scanAll,
      get schema() {
        return structuredClone(store.schema);
      },
    });
  }

  private beginGroup() {
    this.idx.db.exec("BEGIN IMMEDIATE");
    const deferred = Promise.withResolvers<void>();
    // The durable caller observes rejection. Avoid an unhandled rejection if it never asks.
    void deferred.promise.catch(() => {});
    this.group = deferred;
    const group = this.group;
    queueMicrotask(() => {
      if (this.group !== group) return;
      try {
        this.endGroup();
      } catch {
        /* durable() reports the terminal disk failure. */
      }
    });
  }

  private applyPlan<T>(mode: "commit" | "reset", build: (read: StoreReadView) => StorePlan<T>) {
    const plan = build(this.readView());
    if (thenable(plan) || thenable(plan?.value)) throw new Error("Store planning must be synchronous");
    if (!plan?.batch || typeof plan.batch !== "object") throw new Error("Invalid Store plan");
    const batch = preserveNativeTerminals(this.readView(), plan.batch, mode === "reset");
    const notify =
      batch.puts?.length && this.opts.prepareNotification
        ? this.opts.prepareNotification(this.readView(), batch.puts)
        : undefined;
    if (mode === "reset") this.idx.clearRecords();
    this.idx.apply(batch);
    return { value: plan.value, localSave: batch.localSave, notify };
  }

  /** Final reads, pure planning and one SQL mutation share this synchronous rollback boundary. */
  plan<T>(mode: "commit" | "reset", build: (read: StoreReadView) => StorePlan<T>) {
    this.assertMutable();
    if (mode !== "commit" && mode !== "reset") throw new Error("Invalid Store planning mode");
    this.planning = true;
    try {
      if (!this.opts.groupCommit || this.opts.upgradeJournal?.enabled) return this.planImmediate(mode, build);
      const created = !this.group;
      if (created) this.beginGroup();
      this.idx.db.exec("SAVEPOINT records_commit");
      try {
        const { value, notify } = this.applyPlan(mode, build);
        this.idx.db.exec("RELEASE records_commit");
        // A failed savepoint can share a group with successful writes.
        // Subscribe only after this plan has released its own savepoint.
        if (notify) void this.group!.promise.then(notify, () => {});
        return value;
      } catch (error) {
        this.idx.db.exec("ROLLBACK TO records_commit; RELEASE records_commit");
        if (created) {
          const group = this.group!;
          this.group = null;
          this.idx.db.exec("ROLLBACK");
          group.resolve();
        }
        throw error;
      }
    } finally {
      this.planning = false;
    }
  }

  private planImmediate<T>(mode: "commit" | "reset", build: (read: StoreReadView) => StorePlan<T>) {
    this.idx.db.exec("BEGIN IMMEDIATE");
    try {
      const { value, localSave, notify } = this.applyPlan(mode, build);
      const publish = localSave && this.opts.upgradeJournal?.prepare(this.idx.db, this.path, localSave);
      try {
        this.idx.db.exec("COMMIT");
        publish?.();
        this.idx.documents.maintain();
        if (notify) queueMicrotask(notify);
      } catch (error) {
        this.failure = error;
        throw error;
      }
      return value;
    } catch (error) {
      if (this.idx.db.inTransaction) this.idx.db.exec("ROLLBACK");
      throw error;
    }
  }

  commit(batch: CommitBatch) {
    this.plan("commit", () => ({ batch, value: undefined }));
  }

  /** Trusted derived-index SQL only; source writes continue to use the ordinary plan. */
  readModelPlan<T>(mutate: () => T) {
    this.assertMutable();
    this.endGroup();
    const value = this.plan("commit", () => ({ batch: {}, value: mutate() }));
    this.endGroup();
    return value;
  }
  reset(batch: CommitBatch) {
    this.plan("reset", () => ({ batch, value: undefined }));
  }

  private endGroup() {
    const group = this.group;
    if (!group) return;
    this.group = null;
    try {
      this.idx.db.exec("COMMIT");
      this.idx.documents.maintain();
      group.resolve();
    } catch (error) {
      this.failure = error;
      try {
        this.idx.db.exec("ROLLBACK");
      } catch {
        /* SQLite may already have rolled back. */
      }
      group.reject(error);
      throw error;
    }
  }

  durable() {
    if (this.failure) return Promise.reject(this.failure);
    return this.group?.promise ?? Promise.resolve();
  }

  // Detect any write between a restore comparison and its final synchronous admission.
  changeCounter = () => this.idx.db.query<{ n: number }, []>("SELECT total_changes() AS n").get()!.n;
  forgetLocalOwner(owner: string, migrationReceipt?: string) {
    this.assertMutable();
    this.endGroup();
    const meta = this.meta();
    if (meta.joined || meta.legacy?.state === "converted" || meta.manifest || meta.relayStateId)
      throw new Error("Cannot forget a synchronized owner");
    retireLocalOwner(this.idx.db, owner, migrationReceipt);
    this.idx.documents.collect(true);
  }
  hasPendingSaves = () => !!this.idx.db.query("SELECT 1 FROM pending LIMIT 1").get();
  hasOwnerData = (owner: string) =>
    !!this.idx.db
      .query(`SELECT 1 FROM items WHERE owner=?1 AND vdel=0
      UNION ALL SELECT 1 FROM staged WHERE owner=?1
      UNION ALL SELECT 1 FROM outcomes WHERE status='asset-complete'
        AND save>=('asset:'||?1||':') AND save<('asset:'||?1||';') LIMIT 1`)
      .get(owner);
  hasForeignReference = (id: string, owner: string) =>
    !!this.idx.db
      .query("SELECT 1 FROM refs JOIN items ON refs.src=items.id WHERE refs.dst=? AND items.owner<>? LIMIT 1")
      .get(id, owner);
  ownerItems = (owner: string) =>
    this.idx.db
      .query<{ id: string; kind: string }, [string]>("SELECT id,kind FROM items WHERE owner=? AND vdel=0 ORDER BY id")
      .iterate(owner);
  liveOwners = () => liveOwners(this.idx.db);

  checkpoint() {
    this.assertMutable();
    this.endGroup();
    this.idx.checkpoint();
  }

  close() {
    if (this.closed) return;
    if (this.planning) throw new Error("Reentrant records mutation inside a Store plan");
    try {
      this.endGroup();
    } finally {
      this.closed = true;
      try {
        this.idx.close();
      } finally {
        this.release();
      }
    }
  }
}
