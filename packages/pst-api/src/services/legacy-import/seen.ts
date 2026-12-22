import type { LegacyRecordOwner, LegacyRecordSource } from "pst-db";
import { pendingIndex, type Save, type Store } from "pstdio-records";
import { historyOwnerKey } from "../core-records/history/identity";
import { seenPrincipal } from "../core-records/seen";
import type { HistoryPlan } from "./private-history";
import { importRecord, pendingOperation, type RecordOwner } from "./record-values";

type Group = Awaited<ReturnType<LegacyRecordSource["privateGroups"]>>[number] & { seen?: LegacyRecordOwner };
export const privateGroupsWithSeen = async (source: LegacyRecordSource, device: string) => {
  const groups: Group[] = await source.privateGroups(device);
  for (const { reader, owner } of source.seenOwners) {
    if (!reader) continue;
    if (owner.extensionId !== seenPrincipal(reader)) throw new Error("Unresolved legacy seen principal");
    const group = groups.find(
      (g) => g.owner.projectId === owner.projectId && historyOwnerKey(g) === historyOwnerKey(reader),
    );
    if (group) group.seen = owner;
    else groups.push({ ...reader, owner, count: 0, seen: owner });
  }
  return groups;
};

// A signed-in reader can have acknowledged resources without ever joining
// the private stream. Carry those rows through the same conflict recovery as
// device-local preferences. Joined baselines keep their v1 cursor instead.
export const privateLocalKinds = (plan?: HistoryPlan) => [
  "core/preference",
  ...(plan?.seen && !plan.seen.joined && plan.seen.live ? ["core/seen"] : []),
];

export async function* seenPages(store: Store, plan: HistoryPlan, saves: Save[]) {
  if (!plan.seen) return;
  if (!plan.seen.joined && (plan.seen.after || plan.seen.pending)) throw new Error("Unverified local seen history");
  const owner: RecordOwner = {
    ...plan.seen,
    installed: false,
    schema: {},
    mappings: [],
    privateReader: plan.seen.extensionId,
  };
  for await (const { operation } of plan.source.operations(plan.projectId, owner.id))
    saves.push(pendingOperation(owner, operation, plan.device));
  if (saves.length !== owner.pending) throw new Error("Private seen operation count mismatch");
  const queue = pendingIndex(saves);
  for await (const page of plan.source.pages(plan.projectId, { seen: owner.id })) {
    const puts = [];
    for (const row of page) puts.push(await importRecord(owner, row, queue, true, saves, plan.device, store));
    yield puts;
  }
  if (queue.size) throw new Error("Unresolved private seen edits");
}
