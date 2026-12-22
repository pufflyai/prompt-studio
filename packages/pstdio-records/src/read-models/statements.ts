import type { Database, SQLQueryBindings, Statement } from "bun:sqlite";
import { ReadModelError } from "./errors";

/** Prepared queries belong to this model binding, rather than a process-wide SQL-string cache. */
export class ModelStatements {
  private readonly statements = new Map<string, Statement>();
  private closed = false;
  constructor(private readonly db: Database) {}

  get(sql: string) {
    if (this.closed) throw new ReadModelError("model_closed");
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private temporary(sql: string, bindings: readonly SQLQueryBindings[]) {
    if (this.closed) throw new ReadModelError("model_closed");
    const statement = this.db.prepare(sql);
    try {
      return statement.all(...bindings);
    } finally {
      statement.finalize();
    }
  }

  explain(sql: string, bindings: readonly SQLQueryBindings[]) {
    return this.temporary(`EXPLAIN QUERY PLAN ${sql}`, bindings) as { detail: string }[];
  }

  admit(sql: string, bindings: readonly SQLQueryBindings[]) {
    const details = this.explain(sql, bindings).map((plan) => plan.detail);
    const indexed = details.some((detail) =>
      /\b(?:SCAN|SEARCH) rm_rows_[a-f0-9]+ USING (?:COVERING )?(?:INDEX |PRIMARY KEY)/.test(detail),
    );
    if (!indexed || details.some((detail) => detail.includes("USE TEMP B-TREE")))
      throw new ReadModelError(
        "model_shape_unsupported",
        "The declared model shape has no admitted indexed access path",
      );
  }

  /** Request field subsets/list lengths do not accumulate statements for the owner's lifetime. */
  indexed(sql: string, bindings: readonly SQLQueryBindings[]) {
    this.admit(sql, bindings);
    return this.temporary(sql, bindings);
  }

  clear() {
    const errors: unknown[] = [];
    for (const statement of this.statements.values()) {
      try {
        statement.finalize();
      } catch (error) {
        errors.push(error);
      }
    }
    this.statements.clear();
    if (errors.length) throw new AggregateError(errors, "Read-model statement cleanup failed");
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clear();
  }
}
