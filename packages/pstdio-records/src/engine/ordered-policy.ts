import type { Change, RecordState, Save } from "../core/types";

/** Local canonical rules shared by every replica of a space; no extra wire fields are required. */
export interface OrderedPolicy {
  (input: {
    save: Save;
    /** Canonical state before this save, including earlier saves in the same planned transaction. */
    get(id: string): RecordState | undefined;
  }):
    | { changes: Change[] }
    | { refused: { status: "refused"; code: string; conflicts?: { id: string; path: string }[] } };
  /** A non-conditional group conflicts only on this derived row. The rewritten group is checked again. */
  canReconcileDerivedRow?(input: { row: RecordState; save: Save }): boolean;
  /** Only derived state whose ordered rule resolves concurrent creation can opt in. */
  canAdoptPendingCreation?(input: {
    row: RecordState;
    peer: Pick<RecordState, "id" | "kind" | "val">;
    saves: readonly Save[];
  }): boolean;
}
