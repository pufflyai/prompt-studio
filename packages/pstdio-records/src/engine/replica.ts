import { checkLimits, validateChanges } from "../core/limits";
import { fold } from "../core/merge";
import type { Change, JsonObject, OrderedBatch, Save, Schema } from "../core/types";
import type { Store } from "../store/store";
import type { Meta, PendingEntry, SaveAdmission } from "../store/types";
import { admissionEntry, admissionOf, checkAdmission, withAdmission } from "./admissions";
import { type Adoption, planAdoption, planJoin } from "./adoption";
import { completeTexts, validateKinds } from "./authoring";
import { retainedOutcome } from "./history";
import { planBatches } from "./ordered";
import type { OrderedPolicy } from "./ordered-policy";
import {
  batchPending,
  type ChangeEvent,
  canonicalOf,
  type Orderer,
  pendingIndex,
  pendingTextUpdatesOf,
  type SaveOutcome,
  syncState,
  textStateOf,
  valueChange,
  visible,
  withoutNoops,
} from "./state";

export type { Adoption } from "./adoption";
export type { ChangeEvent, Orderer, PageRecord, SaveOutcome, SaveState } from "./state";
export { LocalOrderer } from "./state";

export interface ReplicaOptions {
  store: Store;
  device: string;
  schema: Schema;
  foldThreshold?: number;
  maxBatchSaves?: number;
  orderedPolicy?: OrderedPolicy;
}
export interface SaveOptions {
  id?: string;
  admission?: SaveAdmission;
  conditional?: boolean;
  actor?: string;
  /** Observed canonical position; defaults to the current position. */
  base?: number;
}

/** A space's canonical records plus this device's durable optimistic queue. */
export class Replica {
  readonly store: Store;
  readonly device: string;
  readonly schema: Schema;
  orderer: Orderer | null = null;
  online = false;
  private pendingList: PendingEntry[] = [];
  private pendingByRecord = new Map<string, Save[]>();
  private listeners = new Set<(event: ChangeEvent) => void>();
  private waiters = new Map<string, Set<(outcome: SaveOutcome | undefined) => void>>();
  private outcomes = new Map<string, SaveOutcome>();
  private flushScheduled = false;
  private inflight: number | null = null;

  constructor(readonly opts: ReplicaOptions) {
    this.store = opts.store;
    this.device = opts.device;
    this.schema = opts.store.schema;
    this.reloadPending();
  }

  private reloadPending() {
    this.pendingList = this.store.pending();
    this.pendingByRecord = pendingIndex(this.pendingList.map((entry) => entry.save));
  }

  meta() {
    return this.store.meta();
  }
  admission = (id: string) => admissionOf(this.store, id);
  pendingCount = () => this.pendingList.length;
  markJoined() {
    if (!this.meta().joined) this.store.commit({ meta: { joined: true } });
  }
  on(listener: (event: ChangeEvent) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: ChangeEvent) {
    void this.store
      .durable()
      .then(() => {
        for (const listener of this.listeners) listener(event);
      })
      .catch(() => {});
  }

  syncState = () => syncState(this.orderer, this.online, this.pendingList.length);

  /** Locally atomic. Await store.durable() before reporting the save to a caller. */
  save(input: Change[], options: SaveOptions = {}) {
    checkAdmission(this.store, options.id, options.admission);
    // The durable queue must not retain caller-owned mutable objects.
    validateChanges(input, this.schema);
    let changes = structuredClone(input);
    const current = this.store.getMany(changes.map((change) => ({ id: change.id })));
    validateKinds(changes, current);
    completeTexts(changes, (id, path) => this.textState(id, path));
    if (!options.conditional) changes = withoutNoops(changes, current);
    const meta = this.store.meta();
    if (
      options.base !== undefined &&
      (!Number.isSafeInteger(options.base) || options.base < 0 || options.base > meta.appliedPos)
    )
      throw new Error("Invalid observed position");
    const save: Save = {
      id: options.id ?? `${this.device}:${changes.length ? meta.saveN + 1 : "noop"}`,
      device: this.device,
      base: options.base ?? meta.appliedPos,
      changes,
      at: Date.now(),
      ...(options.conditional ? { conditional: true } : {}),
      ...(options.actor ? { actor: options.actor } : {}),
    };
    if (!changes.length) {
      if (options.admission)
        this.store.commit({ outcomes: [admissionEntry(save.id, options.admission, { status: "synced" })] });
      this.outcomes.set(save.id, { status: "synced" });
      return save;
    }
    const next = [...this.pendingList, { save, batch: null }];
    const index = pendingIndex(next.map((entry) => entry.save));
    const kinds = new Map(changes.map((change) => [change.id, change.kind]));
    const puts = [...kinds].flatMap(([id, kind]) => {
      const record = visible(id, kind, canonicalOf(current.get(id)), index.get(id));
      return record ? [record] : [];
    });
    checkLimits(puts);
    if (this.orderer?.immediate) {
      this.applyBatches(
        [{ seq: meta.appliedSeq + 1, device: this.device, counter: meta.counter + 1, saves: [save] }],
        "local",
        { saveN: meta.saveN + 1, counter: meta.counter + 1 },
        options.admission ? { id: save.id, admission: options.admission } : undefined,
      );
    } else {
      this.store.commit({
        puts,
        pendingAdd: [save],
        meta: { saveN: meta.saveN + 1 },
        ...(options.admission && { outcomes: [admissionEntry(save.id, options.admission)] }),
      });
      this.outcomes.delete(save.id);
      this.pendingList = next;
      this.pendingByRecord = index;
      this.emit({ ids: [...kinds.keys()], kinds: [...new Set(kinds.values())], origin: "local", seq: meta.appliedSeq });
      this.maybeFold();
      this.scheduleFlush();
    }
    return structuredClone(save);
  }

  outcome(saveId: string) {
    const done = this.outcomes.get(saveId) ?? retainedOutcome(this.store, saveId);
    if (done) return this.store.durable().then(() => done);
    if (!this.pendingList.some((entry) => entry.save.id === saveId || entry.save.supersedes?.includes(saveId)))
      return Promise.resolve<SaveOutcome | undefined>(undefined);
    return new Promise<SaveOutcome | undefined>((resolve) => {
      const waiting = this.waiters.get(saveId) ?? new Set();
      waiting.add(resolve);
      this.waiters.set(saveId, waiting);
    });
  }

  saveValue(id: string, kind: string, next: JsonObject) {
    const change = valueChange(id, kind, next, this.store.get(id, kind), this.schema, (path) =>
      this.textState(id, path),
    );
    return change ? this.save([change]) : null;
  }

  pendingTextUpdates(id: string, path: string) {
    return pendingTextUpdatesOf(this.store.get(id), this.pendingByRecord.get(id) ?? [], id, path);
  }

  textState(id: string, path: string) {
    return textStateOf(this.store.get(id), this.pendingByRecord.get(id) ?? [], id, path);
  }

  private maybeFold() {
    const threshold = this.opts.foldThreshold ?? 1000;
    if (this.online || this.pendingList.length <= threshold) return;
    const unsent = this.pendingList.filter((entry) => entry.batch === null);
    if (unsent.length <= threshold) return;
    let saveN = this.store.meta().saveN;
    const folded = fold(
      unsent.map((entry) => entry.save),
      this.device,
      () => `${this.device}:${++saveN}`,
    );
    const next = [
      ...this.pendingList.filter((entry) => entry.batch !== null),
      ...folded.map((save) => ({ save, batch: null })),
    ];
    this.store.commit({ pendingReplace: next, meta: { saveN } });
    this.reloadPending();
  }

  private scheduleFlush() {
    if (this.flushScheduled || !this.orderer || !this.online) return;
    this.flushScheduled = true;
    queueMicrotask(() => {
      this.flushScheduled = false;
      this.flush();
    });
  }

  /** Exactly one batch per replica is outstanding; its stable counter survives restart. */
  flush() {
    if (!this.orderer || !this.online || this.inflight !== null) return;
    // A previous connection may have submitted these; resend() decides what to retry.
    if (this.pendingList.some((entry) => entry.batch !== null)) return;
    const chunk = batchPending(this.pendingList, Math.min(this.opts.maxBatchSaves ?? 2000, 4095));
    if (!chunk.length) return;
    const counter = this.store.meta().counter + 1;
    this.store.commit({ pendingAssign: { ids: chunk.map((entry) => entry.save.id), counter }, meta: { counter } });
    for (const entry of chunk) entry.batch = counter;
    this.push(
      counter,
      chunk.map((entry) => entry.save),
    );
  }

  private push(counter: number, saves: Save[]) {
    this.inflight = counter;
    const orderer = this.orderer;
    void this.store
      .durable()
      .then(() => {
        if (this.online && this.orderer === orderer && this.inflight === counter) orderer?.push(counter, saves);
      })
      .catch(() => {});
  }

  resend(relayMaxCounter: number) {
    this.inflight = null;
    const assigned = this.pendingList.filter((entry) => entry.batch !== null);
    if (assigned.length) {
      const counter = Math.min(...assigned.map((entry) => entry.batch!));
      if (counter > relayMaxCounter)
        this.push(
          counter,
          assigned.filter((entry) => entry.batch === counter).map((entry) => entry.save),
        );
    } else this.flush();
  }

  applyBatches(
    batches: OrderedBatch[],
    origin: "local" | "remote" = "remote",
    extraMeta: Partial<Meta> = {},
    admitted?: { id: string; admission: SaveAdmission },
  ) {
    const plan = planBatches(this.store, this.device, batches, this.pendingList, extraMeta, this.opts.orderedPolicy);
    if (!plan) return;
    this.store.commit(withAdmission(plan.batch, admitted, admitted ? plan.outcomes.get(admitted.id) : undefined));
    // Same-tick bulk imports must not retain every record value until the shared fsync.
    const outcomes = plan.outcomes;
    this.pendingList = plan.remaining;
    this.pendingByRecord = plan.byRecord;
    for (const [id, outcome] of plan.outcomes) this.outcomes.set(id, outcome);
    if (batches.some((batch) => batch.device === this.device && batch.counter === this.inflight)) this.inflight = null;
    void this.store
      .durable()
      .then(() => this.settle(outcomes))
      .catch(() => {});
    if (plan.keys.size)
      this.emit({
        ids: [...plan.keys.keys()],
        kinds: [...plan.kinds],
        origin,
        seq: plan.batch.meta.appliedSeq,
      });
    this.scheduleFlush();
  }

  private settle(outcomes: Map<string, SaveOutcome | undefined>) {
    for (const [id, outcome] of outcomes) {
      for (const waiter of this.waiters.get(id) ?? []) waiter(outcome);
      this.waiters.delete(id);
    }
    while (this.outcomes.size > 10000) this.outcomes.delete(this.outcomes.keys().next().value!);
  }

  /** Queue local data before joining; callers must not re-save the imported changes. */
  prepareJoin() {
    this.store.reset(planJoin(this.store, this.device, this.pendingList));
    this.reloadPending();
    this.inflight = null;
  }

  pageRecords(bucket: number) {
    return this.store.bucket(bucket).flatMap((record) => {
      const canon = canonicalOf(record);
      return canon
        ? [
            {
              id: canon.id,
              kind: canon.kind,
              val: canon.val,
              stamps: canon.stamps,
              texts: canon.texts,
              rev: canon.rev,
              deleted: canon.deleted,
            },
          ]
        : [];
    });
  }

  adopt(input: Adoption) {
    const before = this.pendingList;
    const plan = planAdoption(this.store, this.device, input, before);
    this.store.commit(plan.batch);
    this.reloadPending();
    this.inflight = null;
    const retained = new Set(this.pendingList.map((entry) => entry.save.id));
    const outcomes = new Map<string, SaveOutcome | undefined>(
      before
        .filter((entry) => !retained.has(entry.save.id))
        .flatMap((entry) =>
          [entry.save.id, ...(entry.save.supersedes ?? [])].map(
            (id) => [id, this.outcomes.get(id) ?? retainedOutcome(this.store, id)] as [string, SaveOutcome | undefined],
          ),
        ),
    );
    for (const [id, outcome] of outcomes) if (outcome) this.outcomes.set(id, outcome);
    void this.store
      .durable()
      .then(() => this.settle(outcomes))
      .catch(() => {});
    this.emit({
      ids: plan.batch.puts.map((record) => record.id),
      kinds: Object.keys(this.schema),
      origin: "reset",
      seq: input.upToSeq,
    });
    this.scheduleFlush();
  }
}
