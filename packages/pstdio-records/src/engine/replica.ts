import type { Change, JsonObject, OrderedBatch, Save, Schema } from "../core/types";
import { assertNativeResend, sealNativeAssignments } from "../native/assignment";
import { foldGenericRuns } from "../native/coalescing";
import type { NativeEvidenceFiles } from "../native/evidence-files";
import type { NativeMutationGuard } from "../native/host-turn";
import { NativeOverlay } from "../native/metadata";
import type { NativeAuthorPreparation } from "../native/preparation";
import { type NativeJoinTarget, prepareReplicaJoin } from "../native/replica-join";
import { planReplicaNative } from "../native/replica-plan";
import { adoptNativeReplica } from "../native/replica-transitions";
import { hasNativeTransitionState } from "../native/transition-preparation";
import type { Store } from "../store/store";
import type { Meta, PendingEntry, SaveAdmission } from "../store/types";
import { admissionOf, withAdmission } from "./admissions";
import { type Adoption, matchesConvertedBase, planAdoption } from "./adoption";
import { type AuthoredState, planReplicaSave } from "./author-plan";
import { retainedOutcome, settleReplicaOutcomes } from "./history";
import { planBatches } from "./ordered";
import type { OrderedPolicy } from "./ordered-policy";
import { pageRecordsOf } from "./pages";
import {
  batchPending,
  type ChangeEvent,
  type Orderer,
  pendingIndex,
  pendingTextUpdatesOf,
  type SaveOutcome,
  syncState,
  textStateOf,
  valueChange,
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
  nativeEvidence?: NativeEvidenceFiles;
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
    const state = this.store.plan("commit", (read) =>
      planReplicaSave(
        read,
        this.device,
        this.pendingList,
        input,
        options,
        !!this.orderer?.immediate,
        this.opts.orderedPolicy,
        this.opts.nativeEvidence,
      ),
    );
    this.installAuthored(state);
    return structuredClone(state.save);
  }

  /** Private native final planner; no file/secret await can occur inside its mutation. */
  nativeCommit(prepared: NativeAuthorPreparation, guard: NativeMutationGuard) {
    const result = this.store.plan<ReturnType<typeof planReplicaNative>["value"]>("commit", (read) =>
      planReplicaNative(
        read,
        this.device,
        prepared,
        guard,
        !!this.orderer?.immediate,
        this.opts.orderedPolicy,
        this.opts.nativeEvidence,
      ),
    );
    let afterWrite: { error: unknown } | undefined;
    try {
      if ("authored" in result && result.authored) this.installAuthored(result.authored);
    } catch (error) {
      afterWrite = { error };
    }
    return {
      afterWrite,
      value: result.result,
      visibleChanges: "authored" in result && result.authored ? result.authored.save.changes : [],
    };
  }

  private installAuthored(state: AuthoredState) {
    if (!state.save.changes.length) {
      for (const [id, outcome] of state.outcomes) this.outcomes.set(id, outcome);
      return;
    }
    this.pendingList = state.pending;
    this.pendingByRecord = state.byRecord;
    this.outcomes.delete(state.save.id);
    for (const [id, outcome] of state.outcomes) this.outcomes.set(id, outcome);
    if (state.outcomes.size)
      void this.store
        .durable()
        .then(() => this.settle(state.outcomes))
        .catch(() => {});
    if (state.event?.ids.length) this.emit(state.event);
    if (state.queued) this.maybeFold();
    this.scheduleFlush();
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
    const folded = foldGenericRuns(this.store, unsent, this.device, () => `${this.device}:${++saveN}`);
    const next = [...this.pendingList.filter((entry) => entry.batch !== null), ...folded];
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
    this.store.plan("commit", (read) => {
      const native = new NativeOverlay(read);
      sealNativeAssignments(native, chunk, counter, read.meta());
      return {
        batch: {
          ...native.patch(),
          pendingAssign: { ids: chunk.map((entry) => entry.save.id), counter },
          meta: { counter },
        },
        value: undefined,
      };
    });
    for (const entry of chunk) entry.batch = counter;
    this.push(
      counter,
      chunk.map((entry) => entry.save),
    );
  }

  private push(counter: number, saves: Save[]) {
    assertNativeResend(new NativeOverlay(this.store), saves, counter);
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
    if (!batches.some((batch) => batch.seq > this.meta().appliedSeq)) return;
    const plan = this.store.plan("commit", (read) => {
      const next = planBatches(read, this.device, batches, this.pendingList, extraMeta, this.opts.orderedPolicy, {
        evidence: this.opts.nativeEvidence,
      });
      return {
        batch: next ? withAdmission(next.batch, admitted, admitted ? next.outcomes.get(admitted.id) : undefined) : {},
        value: next,
      };
    });
    if (!plan) return;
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
    settleReplicaOutcomes(outcomes, this.waiters, this.outcomes);
  }

  /** Queue local data before joining; callers must not re-save the imported changes. */
  prepareJoin(observed?: NativeJoinTarget, signal?: AbortSignal) {
    return prepareReplicaJoin(
      this.store,
      this.device,
      this.pendingList,
      this.opts.nativeEvidence,
      observed,
      signal,
      () => {
        this.reloadPending();
        this.inflight = null;
      },
    );
  }

  pageRecords(bucket: number) {
    return pageRecordsOf(this.store, bucket);
  }

  /** Verify and switch in the same synchronous turn. A restart can never see half the switch. */
  tryAdoptConvertedPeer(input: Adoption) {
    if (hasNativeTransitionState(this.store) || !matchesConvertedBase(this.store, input, this.device)) return false;
    const before = this.pendingList;
    for (const { save, batch } of before) {
      if (batch !== null || save.device !== this.device) return false;
      // A new text field has no shared graph. Do not mix it with an unrelated creation in the tail.
      for (const change of save.changes)
        for (const path of Object.keys(change.text ?? {})) if (!this.store.get(change.id)?.texts?.[path]) return false;
    }
    const plan = planAdoption(this.store, this.device, input, before);
    this.store.commit({ ...plan.batch, meta: { ...plan.batch.meta, legacy: null, joined: true } });
    this.installAdoption(input, plan, before);
    return true;
  }

  adopt(input: Adoption, signal = new AbortController().signal) {
    if (hasNativeTransitionState(this.store))
      return adoptNativeReplica(this.store, this.device, this.opts.nativeEvidence, input, signal, (plan, before) =>
        this.installAdoption(input, plan, before),
      );
    const before = this.pendingList;
    const plan = planAdoption(this.store, this.device, input, before);
    this.store.commit(plan.batch);
    this.installAdoption(input, plan, before);
  }

  private installAdoption(input: Adoption, plan: ReturnType<typeof planAdoption>, before: PendingEntry[]) {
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
