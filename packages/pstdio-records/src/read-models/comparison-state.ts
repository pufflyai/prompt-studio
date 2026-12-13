import type { Store } from "../store/store";
import { noteReadModelChange } from "./events";
import type { ModelStatements } from "./statements";
import type { ModelValueRef } from "./value-file-io";
import type { ModelValueStore } from "./value-store";
import { modelHash } from "./values";

export interface DictionaryHead {
  key: string;
  gen: string;
  health: number;
  available: number;
  pending: string | null;
}
export interface DictionaryNode {
  id: number;
  sha256: string;
  byte_length: number;
  slot: string;
  l: number | null;
  r: number | null;
  height: number;
  uses: number;
}
export interface DictionaryFault {
  gen: string;
  sha256: string;
  byte_length: number;
  after_model: string;
  after_item: string;
  after_field: string;
}
export class DictionaryUnavailable extends Error {
  constructor(
    readonly key: string,
    readonly gen: string,
    readonly ref?: ModelValueRef,
  ) {
    super("A comparison representative needs exact-byte repair or reconstruction");
  }
}

/** Dictionary SQL is immutable refs, AVL structure and owned reservations; string units stay in files. */
export class ComparisonState {
  private initialized = false;
  constructor(
    readonly store: Store,
    readonly statements: ModelStatements,
    readonly owner: string,
    readonly values: ModelValueStore,
  ) {}

  initialize() {
    if (this.initialized) return;
    this.values.initialize();
    this.store.readModelPlan(() =>
      this.store.idx.db.exec(`
      CREATE TABLE IF NOT EXISTS rm_dictionaries (
        key TEXT PRIMARY KEY,owner TEXT NOT NULL,gen TEXT NOT NULL,health INTEGER NOT NULL,
        available INTEGER NOT NULL,pending TEXT
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_dictionaries_owner ON rm_dictionaries(owner,key);
      CREATE TABLE IF NOT EXISTS rm_dictionary_generations (
        gen TEXT PRIMARY KEY,key TEXT NOT NULL,root INTEGER,counter INTEGER NOT NULL,revision INTEGER NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_dictionary_key ON rm_dictionary_generations(key,gen);
      CREATE TABLE IF NOT EXISTS rm_dictionary_nodes (
        gen TEXT NOT NULL,id INTEGER NOT NULL,sha256 TEXT NOT NULL,byte_length INTEGER NOT NULL,
        slot TEXT NOT NULL,l INTEGER,r INTEGER,height INTEGER NOT NULL,uses INTEGER NOT NULL,
        PRIMARY KEY(gen,id)
      ) WITHOUT ROWID;
      CREATE UNIQUE INDEX IF NOT EXISTS rm_dictionary_slot ON rm_dictionary_nodes(gen,slot);
      CREATE INDEX IF NOT EXISTS rm_dictionary_node_hash ON rm_dictionary_nodes(gen,sha256,id,byte_length);
      CREATE TABLE IF NOT EXISTS rm_dictionary_uses (
        use_id TEXT PRIMARY KEY,gen TEXT NOT NULL,node INTEGER NOT NULL,attempt TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_dictionary_use_node ON rm_dictionary_uses(gen,node,use_id);
      CREATE INDEX IF NOT EXISTS rm_dictionary_use_attempt ON rm_dictionary_uses(attempt,use_id);
      CREATE TABLE IF NOT EXISTS rm_dictionary_faults (
        key TEXT NOT NULL,gen TEXT NOT NULL,sha256 TEXT NOT NULL,byte_length INTEGER NOT NULL,
        after_model TEXT NOT NULL DEFAULT '',after_item TEXT NOT NULL DEFAULT '',after_field TEXT NOT NULL DEFAULT '',
        PRIMARY KEY(key,gen,sha256)
      ) WITHOUT ROWID;
    `),
    );
    this.initialized = true;
  }

  head(key: string) {
    return this.statements
      .get("SELECT key,gen,health,available,pending FROM rm_dictionaries WHERE key=? AND owner=?")
      .get(key, this.owner) as DictionaryHead | null;
  }

  ensure(key: string) {
    this.initialize();
    return this.store.readModelPlan(() => {
      let head = this.head(key);
      if (!head) {
        const gen = modelHash([key, "initial"]);
        this.statements.get("INSERT INTO rm_dictionary_generations VALUES(?,?,NULL,0,0)").run(gen, key);
        this.statements.get("INSERT INTO rm_dictionaries VALUES(?,?,?,0,1,NULL)").run(key, this.owner, gen);
        head = this.head(key)!;
      }
      return head;
    });
  }

  generation(gen: string) {
    const row = this.statements
      .get("SELECT root,counter,revision FROM rm_dictionary_generations WHERE gen=?")
      .get(gen) as { root: number | null; counter: number; revision: number } | null;
    if (!row) throw new Error("Comparison generation was retired");
    return row;
  }

  requireGeneration(key: string, gen: string, health?: number) {
    const head = this.head(key);
    if (!head || (health !== undefined && head.health !== health)) throw new DictionaryUnavailable(key, gen);
    if ((head.gen !== gen || !head.available) && head.pending !== gen) throw new DictionaryUnavailable(key, gen);
    if (this.statements.get("SELECT 1 FROM rm_dictionary_faults WHERE key=? AND gen=? LIMIT 1").get(key, gen))
      throw new DictionaryUnavailable(key, gen);
    return head;
  }

  node(gen: string, id: number | null): DictionaryNode | null {
    if (id === null) return null;
    const node = this.statements
      .get("SELECT * FROM rm_dictionary_nodes WHERE gen=? AND id=?")
      .get(gen, id) as DictionaryNode | null;
    if (!node) throw new Error("Comparison tree lost a rooted node");
    return node;
  }

  write(gen: string, node: DictionaryNode) {
    this.statements
      .get("UPDATE rm_dictionary_nodes SET l=?,r=?,height=?,uses=? WHERE gen=? AND id=?")
      .run(node.l, node.r, node.height, node.uses, gen, node.id);
  }

  root(gen: string, root: number | null) {
    this.statements.get("UPDATE rm_dictionary_generations SET root=?,revision=revision+1 WHERE gen=?").run(root, gen);
  }

  fault(key: string, gen: string, ref: ModelValueRef) {
    this.store.readModelPlan(() => {
      const head = this.head(key);
      if (head?.gen !== gen && head?.pending !== gen) return;
      const changed = this.statements
        .get("INSERT OR IGNORE INTO rm_dictionary_faults(key,gen,sha256,byte_length) VALUES(?,?,?,?)")
        .run(key, gen, ref.sha256, ref.byteLength).changes;
      if (changed) {
        this.statements.get("UPDATE rm_dictionaries SET available=0,health=health+1 WHERE key=?").run(key);
        noteReadModelChange(this.store.idx.db);
      }
    });
  }

  replacement(key: string) {
    return this.store.readModelPlan(() => {
      const head = this.head(key)!;
      if (head.available) return head.gen;
      if (head.pending) return head.pending;
      const gen = modelHash([key, head.gen, head.health, "replacement"]);
      this.statements.get("INSERT OR IGNORE INTO rm_dictionary_generations VALUES(?,?,NULL,0,0)").run(gen, key);
      this.statements.get("UPDATE rm_dictionaries SET pending=? WHERE key=?").run(gen, key);
      return gen;
    });
  }

  /** Caller has checked completed source/layout readiness in this same Store plan. */
  activate(key: string, gen: string) {
    const head = this.requireGeneration(key, gen);
    if (head.gen === gen && head.available) return;
    if (head.pending !== gen) throw new Error("Comparison replacement lost its admission");
    this.statements
      .get("UPDATE rm_dictionaries SET gen=?,pending=NULL,available=1,health=health+1 WHERE key=?")
      .run(gen, key);
    noteReadModelChange(this.store.idx.db);
  }

  private retireGeneration(key: string, gen: string) {
    if (
      this.statements.get("SELECT 1 FROM rm_dictionary_nodes WHERE gen=? LIMIT 1").get(gen) ||
      this.statements.get("SELECT 1 FROM rm_dictionary_uses WHERE gen=? LIMIT 1").get(gen)
    )
      throw new Error("An unrooted dictionary still owns class reservations");
    const faults = this.statements
      .get("SELECT sha256 FROM rm_dictionary_faults WHERE key=? AND gen=? ORDER BY sha256 LIMIT 500")
      .all(key, gen) as { sha256: string }[];
    for (const fault of faults)
      this.statements
        .get("DELETE FROM rm_dictionary_faults WHERE key=? AND gen=? AND sha256=?")
        .run(key, gen, fault.sha256);
    if (faults.length === 500) return false;
    this.statements.get("DELETE FROM rm_dictionary_generations WHERE gen=?").run(gen);
    return true;
  }

  private retireKey(key: string) {
    const referenced = !!this.statements.get("SELECT 1 FROM rm_profile_dictionaries WHERE key=? LIMIT 1").get(key);
    const head = this.head(key)!;
    const generations = this.statements
      .get(`SELECT gen FROM rm_dictionary_generations g WHERE key=?
      AND (?=0 OR (gen<>? AND gen<>coalesce(?,'')))
      AND NOT EXISTS(SELECT 1 FROM rm_profile_model_generations m WHERE m.gen=g.gen)
      ORDER BY gen LIMIT 500`)
      .all(key, Number(referenced), head.gen, head.pending) as { gen: string }[];
    let more = generations.length === 500;
    for (const { gen } of generations) if (!this.retireGeneration(key, gen)) more = true;
    if (more) return false;
    if (!referenced && !this.statements.get("SELECT 1 FROM rm_dictionary_generations WHERE key=? LIMIT 1").get(key))
      this.statements.get("DELETE FROM rm_dictionaries WHERE key=?").run(key);
    return true;
  }

  /** Post-drain metadata cleanup; finite indexed pages never need representative bytes. */
  async collect(check: () => void) {
    if (!this.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE name='rm_dictionaries'").get()) return;
    let after = "";
    for (;;) {
      check();
      const keys = this.statements
        .get("SELECT key FROM rm_dictionaries WHERE owner=? AND key>? ORDER BY key LIMIT 500")
        .all(this.owner, after) as { key: string }[];
      if (!keys.length) return;
      for (const { key } of keys) {
        for (;;) {
          check();
          if (this.store.readModelPlan(() => this.retireKey(key))) break;
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        after = key;
      }
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
}
