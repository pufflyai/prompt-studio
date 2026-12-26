// Local memory budgets, shared by readers and writers. Whole pages and batches can contain
// document text and editing state beyond the structured record budget (ADR 0184).
// Manifests and summaries carry only head metadata, device counters and page references.
export const decodeBudget = (kind: "frame" | "control") => (kind === "frame" ? 64 : 4) * 1024 * 1024;

/** A local resource failure must leave the canonical sequence available for retry. */
export class RecordsDecodeBudgetError extends Error {
  constructor(limit: number) {
    super(`Records sync exceeded this device's decode budget of ${limit} bytes`);
    this.name = "RecordsDecodeBudgetError";
  }
}
