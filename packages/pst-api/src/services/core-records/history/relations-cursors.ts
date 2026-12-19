import type { Store } from "pstdio-records";

export type HistoryReferenceCursor = NonNullable<ReturnType<Store["referenceTargetPage"]>["next"]>;
export type HistoryReference = ReturnType<Store["referenceTargetPage"]>["rows"][number];
export const historyReferenceCursor = (row: HistoryReference) => [row.dst, row.role, row.src] as HistoryReferenceCursor;
export const compareHistoryReferenceCursors = (left: HistoryReferenceCursor, right: HistoryReferenceCursor) => {
  for (let i = 0; i < 3; i++) {
    const order = Buffer.compare(Buffer.from(left[i]!), Buffer.from(right[i]!));
    if (order) return order;
  }
  return 0;
};
