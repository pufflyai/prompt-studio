import type { Store } from "../store/store";
import type { ModelValueRef } from "./value-file-io";
import type { PreparedModelValue, RetiredModelValue } from "./value-files";

interface ValueRow {
  sha256: string;
  byte_length: number;
}
interface PreparationRow extends ValueRow {
  operation: string;
}

/** Derived references/lifecycle only. Current payloads are immutable files, never auxiliary SQL JSON. */
export class ModelValueState {
  private initialized = false;
  constructor(
    private readonly store: Store,
    private readonly owner: string,
  ) {}

  present() {
    return !!this.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='rm_value_refs'").get();
  }

  initialize() {
    if (this.initialized) return;
    this.store.readModelPlan(() => {
      this.store.idx.db.exec(`
        CREATE TABLE IF NOT EXISTS rm_value_objects (
          owner TEXT NOT NULL,sha256 TEXT NOT NULL,byte_length INTEGER NOT NULL,
          PRIMARY KEY(owner,sha256)
        ) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS rm_value_preparations (
          owner TEXT NOT NULL,operation TEXT NOT NULL,sha256 TEXT NOT NULL,byte_length INTEGER NOT NULL,
          PRIMARY KEY(owner,operation)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS rm_value_preparation_hash ON rm_value_preparations(owner,sha256);
        CREATE TABLE IF NOT EXISTS rm_value_refs (
          model TEXT NOT NULL,item TEXT NOT NULL,field TEXT NOT NULL,owner TEXT NOT NULL,sha256 TEXT NOT NULL,
          PRIMARY KEY(model,item,field)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS rm_value_ref_hash ON rm_value_refs(owner,sha256,model,item,field);
        CREATE TABLE IF NOT EXISTS rm_profile_value_roots (
          owner TEXT NOT NULL,root TEXT NOT NULL,sha256 TEXT NOT NULL,
          PRIMARY KEY(owner,root)
        ) WITHOUT ROWID;
        CREATE INDEX IF NOT EXISTS rm_profile_value_hash ON rm_profile_value_roots(owner,sha256,root);
      `);
    });
    this.initialized = true;
  }

  prepared(ref: ModelValueRef, operation: string) {
    this.store.readModelPlan(() => {
      const db = this.store.idx.db;
      const previous = db
        .query<{ byte_length: number }, [string, string]>(
          "SELECT byte_length FROM rm_value_objects WHERE owner=? AND sha256=?",
        )
        .get(this.owner, ref.sha256);
      if (previous && previous.byte_length !== ref.byteLength) throw new Error("Conflicting model value identity");
      db.query("INSERT OR IGNORE INTO rm_value_objects VALUES(?,?,?)").run(this.owner, ref.sha256, ref.byteLength);
      db.query("INSERT INTO rm_value_preparations VALUES(?,?,?,?)").run(
        this.owner,
        operation,
        ref.sha256,
        ref.byteLength,
      );
    });
  }

  /** Called in the same checked Store plan that publishes this item's derived metadata row. */
  replace(model: string, item: string, values: ReadonlyMap<string, PreparedModelValue>) {
    const db = this.store.idx.db;
    this.forget(model, item);
    for (const [field, { ref, operation }] of values) {
      const admitted =
        operation === null
          ? db
              .query<ValueRow, [string, string]>(
                "SELECT sha256,byte_length FROM rm_value_objects WHERE owner=? AND sha256=?",
              )
              .get(this.owner, ref.sha256)
          : db
              .query<PreparationRow, [string, string]>(
                "SELECT operation,sha256,byte_length FROM rm_value_preparations WHERE owner=? AND operation=?",
              )
              .get(this.owner, operation);
      if (!admitted || admitted.sha256 !== ref.sha256 || admitted.byte_length !== ref.byteLength)
        throw new Error("Read-model file publication has no matching prepared identity");
      db.query("INSERT INTO rm_value_refs VALUES(?,?,?,?,?)").run(model, item, field, this.owner, ref.sha256);
      if (operation !== null)
        db.query("DELETE FROM rm_value_preparations WHERE owner=? AND operation=?").run(this.owner, operation);
    }
  }

  /** Its range is bounded by the fixed field count of one admitted model/item. */
  forget(model: string, item: string) {
    const registered = this.store.idx.db
      .query<{ owner: string }, [string]>("SELECT owner FROM rm_models WHERE id=?")
      .get(model);
    if (registered?.owner !== this.owner) throw new Error("Read-model value belongs to another owner");
    this.store.idx.db.query("DELETE FROM rm_value_refs WHERE model=? AND item=?").run(model, item);
  }

  references(model: string, item: string) {
    return this.store.idx.db
      .query<ValueRow & { field: string }, [string, string, string]>(
        `SELECT r.field,o.sha256,o.byte_length FROM rm_value_refs r
        JOIN rm_value_objects o ON o.owner=r.owner AND o.sha256=r.sha256
        WHERE r.model=? AND r.item=? AND r.owner=? ORDER BY r.field`,
      )
      .all(model, item, this.owner)
      .map((row) => ({ field: row.field, ref: { sha256: row.sha256, byteLength: row.byte_length } }));
  }

  /** Caller owns the checked plan; durable classes/attempts outlive their originating current row. */
  root(root: string, ref: ModelValueRef) {
    const object = this.store.idx.db
      .query<{ byte_length: number }, [string, string]>(
        "SELECT byte_length FROM rm_value_objects WHERE owner=? AND sha256=?",
      )
      .get(this.owner, ref.sha256);
    if (object?.byte_length !== ref.byteLength) throw new Error("Profile value has no owned prepared identity");
    this.store.idx.db
      .query(
        "INSERT INTO rm_profile_value_roots VALUES(?,?,?) ON CONFLICT(owner,root) DO UPDATE SET sha256=excluded.sha256",
      )
      .run(this.owner, root, ref.sha256);
  }

  unroot(root: string) {
    this.store.idx.db.query("DELETE FROM rm_profile_value_roots WHERE owner=? AND root=?").run(this.owner, root);
  }

  preparations(after = ""): RetiredModelValue[] {
    return this.store.idx.db
      .query<PreparationRow, [string, string]>(
        "SELECT operation,sha256,byte_length FROM rm_value_preparations WHERE owner=? AND operation>? ORDER BY operation LIMIT 500",
      )
      .all(this.owner, after)
      .map((row) => ({ operation: row.operation, ref: { sha256: row.sha256, byteLength: row.byte_length } }));
  }

  matchingPreparations(ref: ModelValueRef, after: string) {
    return this.store.idx.db
      .query<{ operation: string }, [string, string, string, number]>(
        `SELECT operation FROM rm_value_preparations WHERE owner=? AND sha256=? AND operation>?
        AND byte_length=? ORDER BY operation LIMIT 500`,
      )
      .all(this.owner, ref.sha256, after, ref.byteLength);
  }

  objects(after = ""): RetiredModelValue[] {
    return this.store.idx.db
      .query<ValueRow, [string, string]>(
        "SELECT sha256,byte_length FROM rm_value_objects WHERE owner=? AND sha256>? ORDER BY sha256 LIMIT 500",
      )
      .all(this.owner, after)
      .map((row) => ({ ref: { sha256: row.sha256, byteLength: row.byte_length } }));
  }

  unreferenced({ ref, operation }: RetiredModelValue) {
    if (operation) {
      const row = this.store.idx.db
        .query<ValueRow, [string, string]>(
          "SELECT sha256,byte_length FROM rm_value_preparations WHERE owner=? AND operation=?",
        )
        .get(this.owner, operation);
      return row?.sha256 === ref.sha256 && row.byte_length === ref.byteLength;
    }
    return (
      !this.store.idx.db
        .query("SELECT 1 FROM rm_value_refs WHERE owner=? AND sha256=? LIMIT 1")
        .get(this.owner, ref.sha256) &&
      !this.store.idx.db
        .query("SELECT 1 FROM rm_value_preparations WHERE owner=? AND sha256=? LIMIT 1")
        .get(this.owner, ref.sha256) &&
      !this.store.idx.db
        .query("SELECT 1 FROM rm_profile_value_roots WHERE owner=? AND sha256=? LIMIT 1")
        .get(this.owner, ref.sha256)
    );
  }

  removed({ ref, operation }: RetiredModelValue) {
    this.store.readModelPlan(() => {
      if (!this.unreferenced({ ref, operation })) throw new Error("Model file retirement lost its fence");
      const db = this.store.idx.db;
      if (operation)
        db.query("DELETE FROM rm_value_preparations WHERE owner=? AND operation=?").run(this.owner, operation);
      else db.query("DELETE FROM rm_value_objects WHERE owner=? AND sha256=?").run(this.owner, ref.sha256);
    });
  }
}
