import { ReadModelError } from "./errors";
import {
  installationChanged,
  installationCheck,
  installationKey,
  type ModelInstallationRow,
  type ModelInstallations,
} from "./installations";

export interface ModelInstallationCandidate {
  owner: string;
  bundle: string;
  context: string;
  /** Real held binding/readiness and source checks, not caller claims about model IDs. */
  check(): void;
}

/** One common-Store head transaction. Its owner must keep invocation publication gated through durability. */
export class ModelInstallationAttempt {
  private finished = false;
  private rolledBack = false;
  private candidates: readonly ModelInstallationCandidate[] = [];
  constructor(
    private readonly journal: ModelInstallations,
    private readonly rows: readonly ModelInstallationRow[],
    private readonly check: () => void,
    private readonly checkAdmitted: () => void,
  ) {}

  private current(expected: ModelInstallationRow): ModelInstallationRow {
    const row = this.journal.row(expected.owner, expected.bundle);
    if (
      !row ||
      row.attempt !== expected.attempt ||
      row.process !== expected.process ||
      row.source !== expected.source ||
      row.previous_context !== expected.previous_context
    )
      return installationChanged();
    return row;
  }

  private active() {
    if (this.finished || this.rolledBack) throw new ReadModelError("model_closed", "Installation is complete");
  }

  assertCurrent() {
    this.active();
    this.journal.store.readModelPlan(() => {
      installationCheck(this.check);
      for (const candidate of this.candidates) installationCheck(candidate.check);
      for (const expected of this.rows) {
        const row = this.current(expected);
        const head = row.phase === "heads_applied" ? row.candidate_context : row.previous_context;
        if (this.journal.head(row.owner, row.bundle) !== head) installationChanged();
      }
    });
  }

  ready(candidates: readonly ModelInstallationCandidate[]) {
    this.active();
    const selected = new Map(
      candidates.map((candidate) => [installationKey(candidate.owner, candidate.bundle), candidate]),
    );
    if (selected.size !== candidates.length)
      throw new ReadModelError("model_input_invalid", "An installation chooses one cache head per bundle");
    const names = new Set(this.rows.map((row) => installationKey(row.owner, row.bundle)));
    for (const key of selected.keys()) if (!names.has(key)) installationChanged();
    this.journal.store.readModelPlan(() => {
      installationCheck(this.check);
      for (const candidate of candidates) installationCheck(candidate.check);
      for (const expected of this.rows) {
        const row = this.current(expected);
        if (row.phase === "heads_applied" || this.journal.head(row.owner, row.bundle) !== row.previous_context)
          installationChanged();
        this.journal.store.idx.db
          .query(
            "UPDATE rm_installations SET candidate_context=?,phase='ready' WHERE owner=? AND bundle=? AND attempt=?",
          )
          .run(
            selected.get(installationKey(row.owner, row.bundle))?.context ?? null,
            row.owner,
            row.bundle,
            row.attempt,
          );
      }
    });
    this.candidates = [...candidates];
  }

  private verifyHeads() {
    for (const candidate of this.candidates) installationCheck(candidate.check);
    return this.rows.map((expected) => {
      const row = this.current(expected);
      if (row.phase !== "heads_applied" || this.journal.head(row.owner, row.bundle) !== row.candidate_context)
        installationChanged();
      return row;
    });
  }

  admit() {
    this.active();
    this.journal.store.readModelPlan(() => {
      installationCheck(this.check);
      installationCheck(this.checkAdmitted);
      for (const candidate of this.candidates) installationCheck(candidate.check);
      for (const expected of this.rows) {
        const row = this.current(expected);
        if (row.phase !== "ready" || this.journal.head(row.owner, row.bundle) !== row.previous_context)
          installationChanged();
        this.journal.writeHead(row.owner, row.bundle, row.candidate_context);
        this.journal.store.idx.db
          .query("UPDATE rm_installations SET phase='heads_applied' WHERE owner=? AND bundle=? AND attempt=?")
          .run(row.owner, row.bundle, row.attempt);
      }
    });
    return { durable: this.journal.store.durable() };
  }

  assertAdmitted() {
    this.active();
    this.journal.store.readModelPlan(() => {
      installationCheck(this.checkAdmitted);
      this.verifyHeads();
    });
  }

  /** The caller must synchronously publish its precomputed plain state immediately after this returns. */
  finishPublished() {
    this.active();
    this.journal.store.readModelPlan(() => {
      installationCheck(this.checkAdmitted);
      for (const row of this.verifyHeads())
        this.journal.store.idx.db
          .query("DELETE FROM rm_installations WHERE owner=? AND bundle=? AND attempt=?")
          .run(row.owner, row.bundle, row.attempt);
    });
    this.finished = true;
  }

  rollback() {
    if (this.rolledBack) return { durable: this.journal.store.durable() };
    this.journal.store.readModelPlan(() => {
      for (const expected of this.rows) {
        const row = this.finished ? expected : this.current(expected);
        if (this.finished && this.journal.row(row.owner, row.bundle)) installationChanged();
        const head = this.journal.head(row.owner, row.bundle);
        const candidate = this.candidates.find((entry) => entry.owner === row.owner && entry.bundle === row.bundle);
        const applied = this.finished || row.phase === "heads_applied";
        if (head !== row.previous_context && !(applied && head === (candidate?.context ?? null))) installationChanged();
        this.journal.writeHead(row.owner, row.bundle, row.previous_context);
        if (!this.finished)
          this.journal.store.idx.db
            .query("DELETE FROM rm_installations WHERE owner=? AND bundle=? AND attempt=?")
            .run(row.owner, row.bundle, row.attempt);
      }
    });
    this.rolledBack = true;
    return { durable: this.journal.store.durable() };
  }

  async close() {
    if (!this.finished && !this.rolledBack) await this.rollback().durable;
  }
}
