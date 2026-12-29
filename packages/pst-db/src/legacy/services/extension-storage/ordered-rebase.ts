import type { StorageOwner } from "pst-sync";
import {
  coreOwnerId,
  type OrderedAdmission,
  type OrderedDecision,
  type OrderedOperation,
  projectOrderedNativeOperation,
} from "pst-sync/records";
import { isOrderedNativeRequest } from "../../../services/extension-storage/ordered-native-identity";
import { pendingOrderedOperations } from "../../../services/extension-storage/ordered-pending";
import { projectBoundedOrderedOperation } from "../../../services/extension-storage/ordered-policy";
import { createOrderedCanonicalBatch } from "./ordered-canonical-batch";
import type { OrderedJournal } from "./ordered-journal";
import { type OrderedLocalSettlement, settleLocalOrderedSaves } from "./ordered-local-settlement";
import { canProjectOrderedNumbers } from "./ordered-number-canonical";
import type { OrderedNumberRepair } from "./ordered-number-limits";
import { projectWithOrderedNumberPolicy } from "./ordered-number-overlay";
import { createOrderedNumberAccounting } from "./ordered-number-overlay-limits";
import { markOrderedNumberProjectionCurrent, projectPendingNumberRecords } from "./ordered-number-projection";
import { publishOrderedProjection, removeOrderedProjection } from "./ordered-projection";
import { foldOrderedSaves } from "./ordered-return";
import type { OrderedTransaction } from "./ordered-sql";

export { operationDependencies } from "pst-sync/records";

import { operationDependencies } from "pst-sync/records";

export const prepareOrderedAdmission = async (
  journal: OrderedJournal,
  operation: OrderedOperation,
  epoch: string,
  selected?: ReadonlyMap<string, OrderedDecision>,
) => {
  const dependencies: OrderedAdmission["dependencies"] = [];
  for (const [operationId, fingerprint] of operationDependencies(operation)) {
    const known = selected?.get(operationId) ?? (await journal.outcome(operationId));
    dependencies.push({ operationId, fingerprint, epoch: known?.epoch ?? epoch });
  }
  const admission = { epoch, operation, dependencies };
  await journal.admit(admission);
  return admission;
};

export const admissionDecisions = async (journal: OrderedJournal, admission: OrderedAdmission) => {
  const decisions = new Map<string, OrderedDecision>();
  const required = operationDependencies(admission.operation);
  if (required.size !== admission.dependencies.length) throw new Error("Ordered dependency admission is incomplete");
  for (const dependency of admission.dependencies) {
    if (required.get(dependency.operationId) !== dependency.fingerprint)
      throw new Error("Ordered dependency identity changed");
    const decision = await journal.cachedDecision(dependency.operationId, dependency.epoch);
    if (!decision) throw new Error("An ordered dependency requires its exact receipt");
    decisions.set(dependency.operationId, decision);
  }
  return decisions;
};

const pendingClosure = async (journal: OrderedJournal, changed: string[]) => {
  const ids = new Set(changed);
  let frontier = [...ids];
  while (frontier.length) {
    const next = new Set<string>();
    for await (const { operation } of pendingOrderedOperations(journal, frontier)) {
      for (const edit of operation.edits) {
        if (ids.has(edit.recordId)) continue;
        ids.add(edit.recordId);
        next.add(edit.recordId);
      }
    }
    frontier = [...next];
  }
  return [...ids];
};

export const knownDependencies = async (journal: OrderedJournal, operation: OrderedOperation) => {
  const decisions = new Map<string, OrderedDecision>();
  for (const id of operationDependencies(operation).keys()) {
    const known = await journal.knownDependency(id);
    if (known) decisions.set(id, known);
  }
  return decisions;
};

export const projectPendingOrderedRecords = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  changed: string[],
  blocked: ReadonlySet<string>,
  hasPending: boolean,
) => {
  const ids = hasPending ? await pendingClosure(journal, changed) : changed;
  const views = await journal.canonical(ids);
  const numberAccounting = owner.extensionId === coreOwnerId ? createOrderedNumberAccounting(views) : undefined;
  const suppressed = new Set(blocked);
  for await (const { operation, requestFingerprint } of hasPending ? pendingOrderedOperations(journal, ids) : []) {
    if (suppressed.has(operation.operationId)) continue;
    // This is a local projection decision, never a fabricated canonical receipt. A child
    // cannot project structs/observations from a parent already excluded by this rebase.
    if ([...operationDependencies(operation).keys()].some((id) => suppressed.has(id))) {
      suppressed.add(operation.operationId);
      continue;
    }
    const decisions = await knownDependencies(journal, operation);
    let records = isOrderedNativeRequest(requestFingerprint)
      ? await projectOrderedNativeOperation(views, operation, decisions)
      : await projectBoundedOrderedOperation(views, operation, decisions);
    if (!(await canProjectOrderedNumbers(tx, owner, records))) records = [];
    if (!records.length) suppressed.add(operation.operationId);
    const projected = await projectPendingNumberRecords(tx, owner, views, records, operation);
    if (!projected.matches) suppressed.add(operation.operationId);
    numberAccounting?.add(projected.records);
    for (const record of projected.records) views.set(record.recordId, record);
  }
  return {
    ids,
    views,
    suppressed,
    validateNumbers: (repairs: OrderedNumberRepair[]) => numberAccounting?.validate(repairs),
  };
};

/** Expand atomic-group membership before replaying bounded pending pages in authored order. */
export const rebaseOrderedProjection = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  changed: string[],
  authored?: OrderedLocalSettlement,
) => {
  // Number admission reads canonical SQL directly. Other owners can publish the
  // settled author group's confirmed state in the same row write as its projection.
  const canonical = owner.extensionId === coreOwnerId ? undefined : createOrderedCanonicalBatch(journal);
  const source = journal;
  // A founding upload in flight keeps new saves pending until the relay accepts or refuses its state.
  const local = journal.settlementHeld
    ? undefined
    : await settleLocalOrderedSaves(journal, tx, owner, undefined, canonical, authored);
  changed = [...new Set([...changed, ...(local?.changed ?? [])])];
  journal = canonical?.journal ?? journal;
  const hasPending = !canonical || (local?.pending ?? true);
  if (hasPending) changed = [...new Set([...changed, ...(await foldOrderedSaves(journal, tx, owner, changed))])];
  const { ids, views, events, suppressed } = await projectWithOrderedNumberPolicy(
    journal,
    tx,
    owner,
    changed,
    (ids, blocked) => projectPendingOrderedRecords(journal, tx, owner, ids, blocked, hasPending),
  );
  const removed = await removeOrderedProjection(
    tx,
    owner,
    ids.filter((id) => !views.has(id)),
  );
  const saved = await publishOrderedProjection(tx, owner, [...views.values()], {
    confirmed: canonical?.staged,
    hasPending,
    previous: hasPending ? undefined : canonical?.previous,
  });
  source.forgetCanonicalReads?.();
  await markOrderedNumberProjectionCurrent(tx, owner);
  return { ...saved, projected: saved.projected + removed, views, events, suppressed, recordIds: ids };
};
