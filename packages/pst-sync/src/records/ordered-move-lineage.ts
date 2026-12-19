import { operationDependencies } from "./ordered-dependencies";
import { collectionMovePairs } from "./ordered-move-stamps";
import type { OrderedObservation, OrderedOperation } from "./ordered-operation";

export interface StrandedOrigin {
  from: string;
  to: string;
  observed: OrderedObservation;
}

/** Follow exact dependencies within one record, including edits that delete and recreate it. */
export const traceMoveDescendants = (move: OrderedOperation) => {
  const sources = collectionMovePairs(move);
  const ancestors = new Map([...sources.keys()].map((id) => [id, new Map([[move.operationId, move.fingerprint]])]));
  return (operation: OrderedOperation) => {
    const origins: StrandedOrigin[] = [];
    for (const edit of operation.edits) {
      const known = ancestors.get(edit.recordId);
      const source = sources.get(edit.recordId);
      if (!known || !source?.condition || !("stamps" in source.condition)) continue;
      const dependencies = operationDependencies({ ...operation, edits: [edit] });
      if (![...dependencies].some(([id, digest]) => known.get(id) === digest)) continue;
      origins.push({ from: source.recordId, to: edit.recordId, observed: source.condition });
      known.set(operation.operationId, operation.fingerprint);
    }
    return origins;
  };
};
