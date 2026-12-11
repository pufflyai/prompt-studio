import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { CountQuery, Schema, WindowQuery } from "../core/types";
import type { InternalAssetMetadata } from "./asset-metadata-types";
import { assetMetadataPage, retainedAssetDrafts, retainedAssetStages } from "./asset-retention";
import { acquireWriter } from "./lock";
import { SqliteIndex } from "./sqlite-index";
import type { CommitBatch, ReferenceQuery } from "./types";

export interface StoreOptions {
  /** Explicit space file. With dir alone, the file is dir/state.db. */
  path?: string;
  dir?: string;
  schema: Schema;
  /** Same-tick commits share one fsync. Call durable() before reporting a save. */
  groupCommit?: boolean;
}

interface CommitGroup {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: unknown) => void;
}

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
  count = (kind?: string) => this.idx.count(kind);
  countMatching = (query: CountQuery) => this.idx.countMatching(query);
  referencePage = (query: ReferenceQuery) => this.idx.referencePage(query);
  hasReference = (id: string, dir: "in" | "out" = "in") => this.idx.hasReference(id, dir);
  valueBytes = (query: Omit<CountQuery, "groupBy">, field: string) => this.idx.valueBytes(query, field);
  bucket = (bucket: number) => this.idx.bucket(bucket);
  scanAll = () => this.idx.scanAll();
  meta = () => this.idx.meta();
  pending = () => this.idx.pending();
  outcome = (save: string) => this.idx.outcome(save);
  hasPending = (id: string) => this.idx.hasPending(id);
  staged = (owner: string, operation: string) => this.idx.staged(owner, operation);
  assetMetadataPage = (type: InternalAssetMetadata["type"], after?: [string, string]) =>
    assetMetadataPage(this.idx.db, type, after);
  retainedAssetDrafts = () => retainedAssetDrafts(this.idx.db);
  retainedAssetStages = () => retainedAssetStages(this.idx.db);
  kinds = () => structuredClone(this.idx.schema);

  registerKinds(schema: Schema) {
    this.assertOpen();
    this.endGroup();
    this.idx.registerKinds(schema);
  }

  private assertOpen() {
    if (this.closed) throw new Error("Records file is closed");
    if (this.failure) throw this.failure;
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

  private write(batch: CommitBatch, reset = false) {
    this.assertOpen();
    if (!this.opts.groupCommit) {
      this.idx.db.transaction(() => {
        if (reset) this.idx.clearRecords();
        this.idx.apply(batch);
      })();
      return;
    }
    if (!this.group) this.beginGroup();
    this.idx.db.exec("SAVEPOINT records_commit");
    try {
      if (reset) this.idx.clearRecords();
      this.idx.apply(batch);
      this.idx.db.exec("RELEASE records_commit");
    } catch (error) {
      this.idx.db.exec("ROLLBACK TO records_commit; RELEASE records_commit");
      throw error;
    }
  }

  commit(batch: CommitBatch) {
    this.write(batch);
  }
  reset(batch: CommitBatch) {
    this.write(batch, true);
  }

  private endGroup() {
    const group = this.group;
    if (!group) return;
    this.group = null;
    try {
      this.idx.db.exec("COMMIT");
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

  checkpoint() {
    this.assertOpen();
    this.endGroup();
    this.idx.checkpoint();
  }

  close() {
    if (this.closed) return;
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
