import type { HistoryChange, HistorySourceOwner } from "pstdio-db/sqlite";
import type { Cursor } from "pstdio-records";
import type { PrivateRecordOwner } from "../preferences-store";
import type { createHistoryHandoff } from "./relations-handoff";
import type { HistoryLinkOwnership } from "./relations-owner";
import type { createHistoryRepair } from "./relations-repair";
import { historySourceIn } from "./relations-state";
import type { HistoryLinkSource, HistoryRelationInput } from "./relations-types";

export const createHistoryReconciliation = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  handoff: ReturnType<typeof createHistoryHandoff>,
  repair: ReturnType<typeof createHistoryRepair>,
) => {
  const live = (source: HistoryLinkSource) => {
    const row = ownership.sourceRow(source);
    if (row && "deleted_at" in row && row.deleted_at !== null) return false;
    return !input.local.history.change(source.kind, source.entityId)?.deleted;
  };
  const adopt = async (source: HistoryLinkSource, lease: PrivateRecordOwner | undefined, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    if (source.deviceId !== input.deviceId || !live(source)) return;
    if (!ownership.claimed(source) && lease && !lease.signal.aborted) {
      signal?.throwIfAborted();
      input.local.history.claim(source.kind, source.entityId, source.projectId, lease.owner);
    }
    if (ownership.claimed(source)) await handoff.copy(source);
    signal?.throwIfAborted();
  };
  const reconcileLocal = async (projectId: string, lease: PrivateRecordOwner | undefined, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const owner = ownership.unclaimedOwner(projectId);
    if (!input.exists(owner)) return;
    const handle = await input.open(owner);
    signal?.throwIfAborted();
    for (const kind of ["core/history-session", "core/history-workspace"]) {
      let after: Cursor | undefined;
      do {
        signal?.throwIfAborted();
        const page = await input.admission.fresh(projectId, async () => {
          signal?.throwIfAborted();
          return handle.store.query({ kind, limit: 200, after });
        });
        signal?.throwIfAborted();
        for (const row of page.rows) {
          const source = historySourceIn(projectId, { ...row, kind });
          if (source) await input.admission.fresh(projectId, () => adopt(source, lease, signal));
        }
        after = page.next ?? undefined;
      } while (after);
    }
  };
  const journalBinding = async (source: HistoryLinkSource, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const existing = await ownership.resolve(source);
    signal?.throwIfAborted();
    if (existing?.row?.vdeleted) return undefined;
    if (existing) return existing;
    const claim = ownership.claimed(source);
    const destination = claim
      ? ownership.privateOwner(source.projectId, claim.owner)
      : ownership.unclaimedOwner(source.projectId);
    const binding = await ownership.bind(source, destination, true);
    signal?.throwIfAborted();
    return binding;
  };
  const reconcileJournal = async (projectId: string, lease: PrivateRecordOwner | undefined, signal?: AbortSignal) => {
    let after: Pick<HistoryChange, "kind" | "id"> | undefined;
    while (true) {
      signal?.throwIfAborted();
      const page = input.local.history.pending(200, after);
      if (!page.length) return;
      for (const change of page) {
        if (change.projectId !== projectId || change.deleted) continue;
        const source = { projectId, kind: change.kind, entityId: change.id, deviceId: input.deviceId };
        await input.admission.fresh(projectId, async () => {
          await adopt(source, lease, signal);
          signal?.throwIfAborted();
          if (!ownership.sourceRow(source) || !live(source)) return;
          const bound = await journalBinding(source, signal);
          signal?.throwIfAborted();
          if (bound) await ownership.ensureDescriptor(bound);
          signal?.throwIfAborted();
        });
      }
      after = page.at(-1);
    }
  };
  return async (projectId: string, exactOwner?: HistorySourceOwner, options: { signal?: AbortSignal } = {}) => {
    const { signal } = options;
    signal?.throwIfAborted();
    return input.records.withProjectAdmission(projectId, "history-reconcile", async () => {
      signal?.throwIfAborted();
      const lease = await input.privateOwner?.();
      signal?.throwIfAborted();
      await reconcileLocal(projectId, lease, signal);
      await reconcileJournal(projectId, lease, signal);
      await repair.repair(projectId, exactOwner ?? lease?.owner, { signal });
      signal?.throwIfAborted();
    });
  };
};
