import type { Change, RecordState, Save } from "../core/types";

/** Local canonical rules shared by every replica of a space; no extra wire fields are required. */
export type OrderedPolicy = (input: {
  save: Save;
  /** Canonical state before this save, including earlier saves in the same planned transaction. */
  get(id: string): RecordState | undefined;
}) =>
  | { changes: Change[] }
  | { refused: { status: "refused"; code: string; conflicts?: { id: string; path: string }[] } };
