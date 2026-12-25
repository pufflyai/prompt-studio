import type { MarmaladeAction, MarmaladeState } from "./marmalade.types";
import { applyMarmaladeAction } from "./marmalade-document";

type DocumentSnapshot = Pick<MarmaladeState, "document" | "selectedIds">;
export interface MarmaladeHistory {
  past: DocumentSnapshot[];
  future: DocumentSnapshot[];
  /** Last explicit undo/redo; compatible peer edits leave unfinished gestures valid. */
  boundary: string;
  /** The property control behind the latest step. */
  control?: { id: string; at: number };
}
export const emptyMarmaladeHistory: MarmaladeHistory = { past: [], future: [], boundary: "" };
const snapshot = (state: MarmaladeState) => ({ document: state.document, selectedIds: state.selectedIds });

// Native controls report each pause while someone types or steps a value. One visit to a field is one edit.
const sameEditMs = 2000;

export const applyMarmaladeHistory = (
  current: MarmaladeState,
  history: MarmaladeHistory,
  action: MarmaladeAction,
  control?: MarmaladeHistory["control"],
) => {
  const { control: previous, ...steps } = history;
  if (action.type === "undo" || action.type === "redo") {
    const undo = action.type === "undo";
    const source = undo ? history.past : history.future;
    const target = source.at(-1);
    if (!target) return { state: current, history };
    const saved = snapshot(current);
    return {
      state: { ...current, ...structuredClone(snapshot(target as MarmaladeState)) },
      history: {
        ...steps,
        past: undo ? source.slice(0, -1) : [...history.past, saved],
        future: undo ? [...history.future, saved] : source.slice(0, -1),
      },
    };
  }
  const state = applyMarmaladeAction(current, action);
  if (JSON.stringify(state.document) === JSON.stringify(current.document)) return { state, history };
  const continues = control && previous?.id === control.id && control.at - previous.at < sameEditMs;
  return {
    state,
    history: {
      ...steps,
      past: continues ? history.past : [...history.past, snapshot(current)].slice(-20),
      future: [],
      ...(control && { control }),
    },
  };
};
