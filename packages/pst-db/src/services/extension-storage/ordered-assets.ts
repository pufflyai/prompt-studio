import type { OrderedOperation } from "pst-sync/records";
import { assetSchema } from "pst-sync-contracts";
export const operationAssets = (operation: OrderedOperation) =>
  operation.edits.flatMap((edit) =>
    edit.changes.flatMap((change) => {
      if (!("set" in change)) return [];
      let value = change.set;
      if (!change.path.length && value && typeof value === "object" && !Array.isArray(value))
        value = value.asset ?? null;
      else if (change.path.length !== 1 || change.path[0] !== "asset") return [];
      return value === null ? [] : [assetSchema.parse(value)];
    }),
  );
