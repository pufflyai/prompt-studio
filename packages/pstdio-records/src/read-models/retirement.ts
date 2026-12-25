import type { Store } from "../store/store";
import { isModelFileField } from "./file-fields";
import type { ModelInstallations } from "./installations";
import { removeModelRelations } from "./relation-state";
import { modelTable } from "./sql";
import type { ModelStatements } from "./statements";
import type { ModelDefinition } from "./types";
import type { ModelValueStore } from "./value-store";

const ROWS = 500;
const BYTES = 4 * 1024 * 1024;
const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));

/** Derived cache ownership only; source items, public receipts and historical files are untouched. */
export class ModelRetirement {
  constructor(
    private readonly store: Store,
    private readonly statements: ModelStatements,
    private readonly installations: ModelInstallations,
    private readonly values: ModelValueStore,
    private readonly profiles?: {
      rooted(model: string): boolean;
      isProfile(model: string): boolean;
      releaseContext(context: string): void;
      removeItem(model: string, item: string): void;
      removed(model: string): void;
      retireAttempts(model: string): boolean;
    },
  ) {}

  pinned(id: string) {
    if (this.profiles?.rooted(id)) return true;
    const row = this.statements.get("SELECT owner,definition FROM rm_models WHERE id=?").get(id) as {
      owner: string;
      definition: string;
    } | null;
    return !!row && this.installations.pinned(row.owner, (JSON.parse(row.definition) as { context: string }).context);
  }

  private head(owner: string, bundle: string) {
    return this.statements.get("SELECT context FROM rm_heads WHERE owner=? AND bundle=?").get(owner, bundle) as {
      context: string;
    } | null;
  }

  private retire(id: string) {
    if (this.pinned(id)) return true;
    const row = this.statements.get("SELECT definition FROM rm_models WHERE id=?").get(id) as {
      definition: string;
    } | null;
    if (!row) return true;
    if (this.profiles?.retireAttempts(id)) return false;
    if (!this.profiles?.isProfile(id)) {
      const { context } = JSON.parse(row.definition) as { context: string };
      this.profiles?.releaseContext(context);
    }
    const definition = (JSON.parse(row.definition) as { definition: ModelDefinition }).definition;
    const files = Object.values(definition.fields).some(isModelFileField);
    const table = modelTable(id);
    this.statements.get("DELETE FROM rm_sources WHERE model=?").run(id);
    this.statements.get("UPDATE rm_models SET ready=0 WHERE id=?").run(id);
    // A concurrent reopen may lease this profile at the next yield. It must rebuild every removed row.
    this.statements.get("INSERT OR IGNORE INTO rm_resets SELECT ?,generation FROM rm_clock WHERE id=1").run(id);
    const rows = this.statements.get(`SELECT item FROM ${table} ORDER BY item LIMIT ?`).all(ROWS) as { item: string }[];
    for (const row of rows) {
      this.profiles?.removeItem(id, row.item);
      if (files) this.values.forget(id, row.item);
      this.statements.get(`DELETE FROM ${table} WHERE item=?`).run(row.item);
    }
    const dirty = this.statements
      .get("SELECT item FROM rm_dirty WHERE model=? ORDER BY item LIMIT ?")
      .all(id, ROWS - rows.length) as { item: string }[];
    for (const row of dirty) this.statements.get("DELETE FROM rm_dirty WHERE model=? AND item=?").run(id, row.item);
    const related = removeModelRelations(id, this.statements, Math.max(0, ROWS - rows.length - dirty.length));
    if (rows.length || dirty.length || related) return false;
    this.statements.get("DELETE FROM rm_resets WHERE model=?").run(id);
    this.statements.get("DELETE FROM rm_models WHERE id=?").run(id);
    this.profiles?.removed(id);
    this.statements.clear();
    this.store.idx.db.exec(`DROP TABLE ${table}`);
    return true;
  }

  step(id: string) {
    return this.store.readModelPlan(() => this.retire(id));
  }

  private page(owner: string, after: string) {
    const rows: { id: string; definition: string }[] = [];
    let bytes = 0;
    for (const row of this.statements
      .get("SELECT id,definition FROM rm_models WHERE owner=? AND id>? ORDER BY id LIMIT ?")
      .iterate(owner, after, ROWS) as Iterable<{ id: string; definition: string }>) {
      const size = Buffer.byteLength(row.definition);
      if (rows.length && bytes + size > BYTES) break;
      rows.push(row);
      bytes += size;
    }
    return rows;
  }

  private removeUnusedHeads(owner: string, declared: ReadonlySet<string>) {
    let after = "";
    const step = () =>
      this.store.readModelPlan(() => {
        const rows = this.statements
          .get("SELECT bundle FROM rm_heads WHERE owner=? AND bundle>? ORDER BY bundle LIMIT ?")
          .all(owner, after, ROWS) as { bundle: string }[];
        for (const row of rows) {
          if (!declared.has(row.bundle) && !this.installations.row(owner, row.bundle))
            this.statements.get("DELETE FROM rm_heads WHERE owner=? AND bundle=?").run(owner, row.bundle);
          after = row.bundle;
        }
        return rows.length;
      });
    return step;
  }

  async prune(owner: string, declared: ReadonlySet<string>, live: () => ReadonlySet<string>, check: () => void) {
    const heads = this.removeUnusedHeads(owner, declared);
    for (;;) {
      check();
      if (heads() < ROWS) break;
      await yieldTurn();
    }
    let after = "";
    for (;;) {
      check();
      const rows = this.page(owner, after);
      if (!rows.length) return;
      for (const row of rows) {
        for (;;) {
          check();
          const done = this.store.readModelPlan(() => {
            if (live().has(row.id)) return true;
            const current = this.statements.get("SELECT definition FROM rm_models WHERE id=?").get(row.id) as {
              definition: string;
            } | null;
            if (!current) return true;
            const definition = JSON.parse(current.definition) as { bundle: string; context: string };
            if (
              !this.profiles?.isProfile(row.id) &&
              this.head(owner, definition.bundle)?.context === definition.context
            )
              return true;
            return this.retire(row.id);
          });
          if (done) break;
          await yieldTurn();
        }
        after = row.id;
      }
      await yieldTurn();
    }
  }
}
