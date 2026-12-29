import type { StorageOwner } from "pst-sync";
import { coreOwnerId, type OrderedOperation } from "pst-sync/records";
import type { applyBoundedOrderedOperation } from "../../../services/extension-storage/ordered-policy";
import { createOrderedJournal } from "./ordered-journal";
import { repairCanonicalNumbers } from "./ordered-number-canonical";
import { OrderedNumberLimitError } from "./ordered-number-limits";
import { OrderedNumberRangeError } from "./ordered-number-repair";
import { withOrderedRecordSavepoint } from "./ordered-record-publication";
import type { OrderedTransaction } from "./ordered-sql";

/** A repaired author group must fit both range and storage limits; roll back its claims before refusing it. */
export const applyOrderedNumberPolicy = async (
  tx: OrderedTransaction,
  owner: StorageOwner,
  operation: OrderedOperation,
  epoch: string,
  result: Awaited<ReturnType<typeof applyBoundedOrderedOperation>>,
  known: boolean,
) => {
  if (owner.extensionId !== coreOwnerId || result.decision.state !== "accepted" || known) return result;
  try {
    const records = await withOrderedRecordSavepoint(tx, (nested) =>
      repairCanonicalNumbers(
        createOrderedJournal(nested, owner),
        nested,
        owner,
        result.records,
        operation,
        JSON.stringify(["canonical", epoch, operation.operationId]),
      ),
    );
    return { ...result, records };
  } catch (error) {
    if (!(error instanceof OrderedNumberRangeError || error instanceof OrderedNumberLimitError)) throw error;
    return { decision: { ...result.decision, state: "refused" as const }, records: [] };
  }
};
