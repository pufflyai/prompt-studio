import type { StorageOwner } from "pstdio-sync";
import {
  collectionMovePairs,
  type OrderedOperation,
  type StrandedOrigin,
  traceMoveDescendants,
} from "pstdio-sync/records";
import type { OrderedJournal } from "./ordered-journal";
import { readOrderedMarker, removeOrderedMarker, saveOrderedMarker } from "./ordered-native-metadata";
import type { OrderedTransaction } from "./ordered-sql";

const marker = (id: string) => JSON.stringify(["pending-move-origin", id]);

// Only pending descendants need this mapping. Settling the original move clears its journal envelope.
export const rememberMoveOrigins = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  move: OrderedOperation,
  checkpointPending?: OrderedOperation[],
) => {
  const ids = [...collectionMovePairs(move).keys()];
  if (!ids.length) return;
  const trace = traceMoveDescendants(move);
  const remember = async (operation: OrderedOperation) => {
    const found = trace(operation);
    if (!found.length) return;
    const key = marker(operation.operationId);
    const previous = await readOrderedMarker<StrandedOrigin[]>(tx, owner, key);
    const byTarget = new Map(previous?.value.map((origin) => [origin.to, origin]));
    for (const origin of found) byTarget.set(origin.to, origin);
    await saveOrderedMarker(tx, owner, key, [...byTarget.values()]);
  };
  if (checkpointPending) {
    for (const operation of checkpointPending) await remember(operation);
    return;
  }
  for (let after = 0; ; ) {
    const page = await journal.pendingFor(ids, { after });
    if (!page.length) return;
    for (const row of page) await remember(row.operation);
    after = page.at(-1)!.sequence;
  }
};

export const takeMoveOrigins = async (tx: OrderedTransaction, owner: StorageOwner, id: string) => {
  const key = marker(id);
  const saved = await readOrderedMarker<StrandedOrigin[]>(tx, owner, key);
  if (saved) await removeOrderedMarker(tx, owner, key);
  return saved?.value;
};
