import { randomUUID } from "node:crypto";
import { canonicalJson } from "pst-sync-contracts";
import type { JsonObject } from "../core/types";
import type { Store } from "../store/store";
import { ReadModelError } from "./errors";
import { ModelInstallationAttempt } from "./installation-attempt";
import { readModelClock } from "./storage-state";

export interface ModelInstallationScope {
  owner: string;
  bundles: readonly string[];
  /** Opaque source refs/version vector only; declaration and input bodies stay with their owners. */
  source: JsonObject;
}
export interface ModelInstallationRow {
  owner: string;
  bundle: string;
  attempt: string;
  process: string;
  source: string;
  previous_context: string | null;
  candidate_context: string | null;
  phase: "preparing" | "ready" | "heads_applied";
}
const ROWS = 500;
const yieldTurn = () => new Promise<void>((resolve) => setImmediate(resolve));
export const installationKey = (owner: string, bundle: string) => JSON.stringify([owner, bundle]);
export const installationChanged = (): never => {
  throw new ReadModelError("model_source_changed", "The model installation no longer owns its cache heads");
};
export const installationCheck = (check: () => void) => {
  if (check() !== undefined) installationChanged();
};

/** Durable cache-root pins; no item bodies, public operation receipts or source authority. */
export class ModelInstallations {
  readonly process: string;
  constructor(readonly store: Store) {
    this.process = readModelClock(store.idx.db).instance;
    store.readModelPlan(() => {
      store.idx.db.exec(`CREATE TABLE IF NOT EXISTS rm_installations (
        owner TEXT NOT NULL,bundle TEXT NOT NULL,attempt TEXT NOT NULL,process TEXT NOT NULL,
        source TEXT NOT NULL,previous_context TEXT,candidate_context TEXT,
        phase TEXT NOT NULL,PRIMARY KEY(owner,bundle)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_installations_previous ON rm_installations(owner,previous_context);
      CREATE INDEX IF NOT EXISTS rm_installations_candidate ON rm_installations(owner,candidate_context);`);
    });
  }

  head(owner: string, bundle: string) {
    return (
      this.store.idx.db
        .query<{ context: string }, [string, string]>("SELECT context FROM rm_heads WHERE owner=? AND bundle=?")
        .get(owner, bundle)?.context ?? null
    );
  }

  row(owner: string, bundle: string) {
    return this.store.idx.db
      .query<ModelInstallationRow, [string, string]>("SELECT * FROM rm_installations WHERE owner=? AND bundle=?")
      .get(owner, bundle);
  }

  pinned(owner: string, context: string) {
    return !!this.store.idx.db
      .query(`SELECT 1 FROM rm_installations WHERE owner=? AND previous_context=?
        UNION ALL SELECT 1 FROM rm_installations WHERE owner=? AND candidate_context=? LIMIT 1`)
      .get(owner, context, owner, context);
  }

  writeHead(owner: string, bundle: string, context: string | null) {
    if (context === null) this.store.idx.db.query("DELETE FROM rm_heads WHERE owner=? AND bundle=?").run(owner, bundle);
    else
      this.store.idx.db
        .query(`INSERT INTO rm_heads VALUES(?,?,?) ON CONFLICT(owner,bundle) DO UPDATE SET context=excluded.context`)
        .run(owner, bundle, context);
  }

  /** A prior process cannot still be writing this file: Store's existing writer lease is a prerequisite. */
  async recover(owner: string, check: () => void) {
    let after = "";
    for (;;) {
      installationCheck(check);
      const rows = this.store.idx.db
        .query<ModelInstallationRow, [string, string, number]>(
          "SELECT * FROM rm_installations WHERE owner=? AND bundle>? ORDER BY bundle LIMIT ?",
        )
        .all(owner, after, ROWS);
      if (!rows.length) return;
      this.store.readModelPlan(() => {
        installationCheck(check);
        for (const previous of rows) {
          const row = this.row(owner, previous.bundle);
          if (!row || row.process === this.process) continue;
          if (row.attempt !== previous.attempt || row.source !== previous.source) installationChanged();
          const head = this.head(owner, row.bundle);
          if (head !== row.previous_context && !(row.phase === "heads_applied" && head === row.candidate_context))
            installationChanged();
          this.writeHead(owner, row.bundle, row.previous_context);
          this.store.idx.db
            .query("DELETE FROM rm_installations WHERE owner=? AND bundle=? AND attempt=?")
            .run(owner, row.bundle, row.attempt);
        }
      });
      after = rows.at(-1)!.bundle;
      if (rows.length < ROWS) return;
      await yieldTurn();
    }
  }

  private async names(scope: ModelInstallationScope, check: () => void) {
    const names = new Set(scope.bundles);
    let after = "";
    for (;;) {
      installationCheck(check);
      const rows = this.store.idx.db
        .query<{ bundle: string }, [string, string, number]>(
          "SELECT bundle FROM rm_heads WHERE owner=? AND bundle>? ORDER BY bundle LIMIT ?",
        )
        .all(scope.owner, after, ROWS);
      for (const row of rows) names.add(row.bundle);
      if (rows.length < ROWS) return [...names].sort();
      after = rows.at(-1)!.bundle;
      await yieldTurn();
    }
  }

  async begin(scopes: readonly ModelInstallationScope[], check: () => void, checkAdmitted: () => void) {
    scopes = scopes.map((scope) => ({ ...scope, bundles: [...scope.bundles], source: structuredClone(scope.source) }));
    const owners = new Set<string>();
    const selected: { scope: ModelInstallationScope; names: string[] }[] = [];
    // There is no recovery or discovery work for owners without persisted roots.
    // Check the whole catalog once per synchronous batch. Resume full checks
    // after any suspension, including paged recovery of existing owners.
    const persisted = this.store.idx.db.query(
      "SELECT 1 FROM rm_installations WHERE owner=?1 UNION ALL SELECT 1 FROM rm_heads WHERE owner=?1 LIMIT 1",
    );
    let batch = 0;
    for (const scope of scopes) {
      if (owners.has(scope.owner)) throw new ReadModelError("model_input_invalid", "Duplicate installation owner");
      owners.add(scope.owner);
      if (batch === ROWS) {
        await yieldTurn();
        batch = 0;
      }
      if (!batch) installationCheck(check);
      if (!persisted.get(scope.owner)) {
        selected.push({ scope, names: [...new Set(scope.bundles)].sort() });
        batch++;
        continue;
      }
      batch = 0;
      await this.recover(scope.owner, check);
      selected.push({ scope, names: await this.names(scope, check) });
    }
    if (!selected.length) throw new ReadModelError("model_input_invalid", "Empty installation scope");
    const attempt = randomUUID();
    const rows = this.store.readModelPlan(() => {
      installationCheck(check);
      const rows: ModelInstallationRow[] = [];
      for (const { scope, names } of selected) {
        const source = canonicalJson(scope.source);
        for (const bundle of names) {
          if (this.row(scope.owner, bundle)) installationChanged();
          const row: ModelInstallationRow = {
            owner: scope.owner,
            bundle,
            attempt,
            process: this.process,
            source,
            previous_context: this.head(scope.owner, bundle),
            candidate_context: null,
            phase: "preparing",
          };
          this.store.idx.db
            .query("INSERT INTO rm_installations VALUES(?,?,?,?,?,?,?,?)")
            .run(row.owner, row.bundle, attempt, row.process, source, row.previous_context, null, row.phase);
          rows.push(row);
        }
      }
      return rows;
    });
    const resource = new ModelInstallationAttempt(this, rows, check, checkAdmitted);
    try {
      await this.store.durable();
      installationCheck(check);
      return resource;
    } catch (error) {
      try {
        await resource.close();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], "Model installation preparation and cleanup failed");
      }
      throw error;
    }
  }
}
