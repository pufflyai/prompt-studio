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
  const adopt = async (source: HistoryLinkSource, lease: PrivateRecordOwner | undefined) => {
    if (source.deviceId !== input.deviceId || !live(source)) return;
    if (!ownership.claimed(source) && lease && !lease.signal.aborted)
      input.local.history.claim(source.kind, source.entityId, source.projectId, lease.owner);
    if (ownership.claimed(source)) await handoff.copy(source);
  };
  const reconcileLocal = async (projectId: string, lease: PrivateRecordOwner | undefined) => {
    const owner = ownership.unclaimedOwner(projectId);
    if (!input.exists(owner)) return;
    const handle = await input.open(owner);
    for (const kind of ["core/history-session", "core/history-workspace"]) {
      let after: Cursor | undefined;
      do {
        const page = await input.admission.fresh(projectId, async () =>
          handle.store.query({ kind, limit: 200, after }),
        );
        for (const row of page.rows) {
          const source = historySourceIn(projectId, { ...row, kind });
          if (source) await input.admission.fresh(projectId, () => adopt(source, lease));
        }
        after = page.next ?? undefined;
      } while (after);
    }
  };
  const journalBinding = async (source: HistoryLinkSource) => {
    const existing = await ownership.resolve(source);
    if (existing?.row?.vdeleted) return undefined;
    if (existing) return existing;
    const claim = ownership.claimed(source);
    const destination = claim
      ? ownership.privateOwner(source.projectId, claim.owner)
      : ownership.unclaimedOwner(source.projectId);
    return ownership.bind(source, destination, true);
  };
  const reconcileJournal = async (projectId: string, lease: PrivateRecordOwner | undefined) => {
    let after: Pick<HistoryChange, "kind" | "id"> | undefined;
    while (true) {
      const page = input.local.history.pending(200, after);
      if (!page.length) return;
      for (const change of page) {
        if (change.projectId !== projectId || change.deleted) continue;
        const source = { projectId, kind: change.kind, entityId: change.id, deviceId: input.deviceId };
        await input.admission.fresh(projectId, async () => {
          await adopt(source, lease);
          if (!ownership.sourceRow(source) || !live(source)) return;
          const bound = await journalBinding(source);
          if (bound) await ownership.ensureDescriptor(bound);
        });
      }
      after = page.at(-1);
    }
  };
  return (projectId: string, exactOwner?: HistorySourceOwner) =>
    input.records.withProjectAdmission(projectId, "history-reconcile", async () => {
      const lease = await input.privateOwner?.();
      await reconcileLocal(projectId, lease);
      await reconcileJournal(projectId, lease);
      await repair.repair(projectId, exactOwner ?? lease?.owner);
    });
};
