import type { Store } from "../store/store";
import { modelMemberIndex, modelMemberOrders, modelMemberTable } from "./membership-layout";
import { invalidateMemberLinks } from "./relation-members";
import { modelOrderColumns, modelSeekFields, modelValueSql } from "./sql";
import type { ModelStatements } from "./statements";
import type { CompiledModel, ModelPlan } from "./types";

const CHUNK = 500;

/** Only current hash/order metadata is SQL-owned. Original arrays and their history remain files. */
export class MembershipState {
  private initialized = false;
  constructor(
    private readonly store: Store,
    private readonly statements: ModelStatements,
  ) {}

  private present() {
    return (
      this.initialized || !!this.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE name='rm_member_heads'").get()
    );
  }

  initialize() {
    if (this.initialized) return;
    this.store.readModelPlan(() =>
      this.store.idx.db.exec(`
      CREATE TABLE IF NOT EXISTS rm_member_heads (
        model TEXT NOT NULL,item TEXT NOT NULL,attempt TEXT NOT NULL,PRIMARY KEY(model,item)
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS rm_member_attempts (
        model TEXT NOT NULL,attempt TEXT NOT NULL,item TEXT NOT NULL,state INTEGER NOT NULL,
        PRIMARY KEY(model,attempt)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS rm_member_work ON rm_member_attempts(model,state,attempt) WHERE state<>1;
    `),
    );
    this.initialized = true;
  }

  register(model: CompiledModel, plan?: ModelPlan) {
    if (!model.members?.length) return;
    const table = modelMemberTable(model.id);
    this.store.idx.db.exec(`CREATE TABLE IF NOT EXISTS ${table} (
      field TEXT NOT NULL,token TEXT NOT NULL,item TEXT NOT NULL,attempt TEXT NOT NULL,
      tie TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(field,token,item,attempt)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS rm_member_attempt_${model.id} ON ${table}(attempt,field,token,item);`);
    if (!plan) return;
    const prefix = modelSeekFields(plan.where).map((field) => modelValueSql("h", field));
    for (const order of modelMemberOrders(plan)) {
      const columns = [
        ...new Set([
          "field",
          "token",
          ...prefix,
          ...modelOrderColumns(model, order).map((key) => `${key.sql} ${key.direction}`),
          "item",
          "attempt",
        ]),
      ];
      this.store.idx.db.exec(
        `CREATE INDEX IF NOT EXISTS ${modelMemberIndex(model, columns)} ON ${table}(${columns.join(",")})`,
      );
    }
  }

  begin(model: string, item: string, attempt: string) {
    this.statements.get("INSERT INTO rm_member_attempts VALUES(?,?,?,0)").run(model, attempt, item);
  }

  write(
    model: string,
    item: string,
    attempt: string,
    field: string,
    tokens: readonly string[],
    tie: string,
    data: string,
  ) {
    const insert = this.statements.get(`INSERT OR IGNORE INTO ${modelMemberTable(model)} VALUES(?,?,?,?,?,?)`);
    for (const token of tokens) insert.run(field, token, item, attempt, tie, data);
  }

  publish(model: string, item: string, attempt: string) {
    const current = this.statements
      .get("SELECT state FROM rm_member_attempts WHERE model=? AND attempt=?")
      .get(model, attempt) as { state: number } | null;
    if (current?.state !== 0) throw new Error("Membership row attempt is no longer prepared");
    this.remove(model, item);
    this.statements.get("INSERT INTO rm_member_heads VALUES(?,?,?)").run(model, item, attempt);
    invalidateMemberLinks(this.statements, model, item, attempt);
    this.statements.get("UPDATE rm_member_attempts SET state=1 WHERE model=? AND attempt=?").run(model, attempt);
  }

  abandon(model: string, attempt: string) {
    this.statements
      .get("UPDATE rm_member_attempts SET state=2 WHERE model=? AND attempt=? AND state=0")
      .run(model, attempt);
  }

  remove(model: string, item: string) {
    if (!this.present()) return;
    const head = this.statements
      .get("SELECT attempt FROM rm_member_heads WHERE model=? AND item=?")
      .get(model, item) as { attempt: string } | null;
    if (!head) return;
    invalidateMemberLinks(this.statements, model, item, head.attempt);
    this.statements.get("UPDATE rm_member_attempts SET state=2 WHERE model=? AND attempt=?").run(model, head.attempt);
    this.statements.get("DELETE FROM rm_member_heads WHERE model=? AND item=?").run(model, item);
  }

  /** A crash leaves state 0; a live preparation is leased until its explicit final cleanup. */
  drain(model: string, active: ReadonlySet<string>) {
    if (!this.present()) return false;
    const work = this.statements
      .get(`SELECT attempt FROM rm_member_attempts
      WHERE model=? AND state<>1 ORDER BY state,attempt LIMIT ?`)
      .all(model, CHUNK) as { attempt: string }[];
    let budget = CHUNK;
    let progressed = false;
    for (const { attempt } of work) {
      if (active.has(attempt)) continue;
      this.abandon(model, attempt);
      const rows = this.statements
        .get(`SELECT field,token,item FROM ${modelMemberTable(model)}
        WHERE attempt=? ORDER BY field,token,item LIMIT ?`)
        .all(attempt, budget) as { field: string; token: string; item: string }[];
      for (const row of rows)
        this.statements
          .get(`DELETE FROM ${modelMemberTable(model)} WHERE field=? AND token=? AND item=? AND attempt=?`)
          .run(row.field, row.token, row.item, attempt);
      progressed = true;
      budget -= Math.max(1, rows.length);
      if (rows.length === 0)
        this.statements.get("DELETE FROM rm_member_attempts WHERE model=? AND attempt=?").run(model, attempt);
      if (budget <= 0) break;
    }
    return progressed;
  }

  drop(model: string) {
    if (!this.present()) return;
    const table = this.store.idx.db.query("SELECT 1 FROM sqlite_schema WHERE name=?").get(modelMemberTable(model));
    if (table) this.store.idx.db.exec(`DROP TABLE ${modelMemberTable(model)}`);
  }
}
