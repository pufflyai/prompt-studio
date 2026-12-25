import * as Y from "yjs";
import { openState, openSummary, type SyncSpace, sealState } from "../encryption";
import type { DocumentRelay } from "./document-sync-types";

const empty = new Y.Doc();
const emptyState = Y.encodeStateAsUpdate(empty);
const emptySummary = Y.encodeStateVector(empty);
const isEmptySummary = (summary: Uint8Array) =>
  summary.length === emptySummary.length && summary.every((byte, index) => byte === emptySummary[index]);

/**
 * Replaces a document nobody uses anymore with an empty latest state that keeps no blobs.
 * The relay then covers every earlier update and state, and its grace-period cleanup removes
 * them and every blob graph only they referenced. A document already in that state, or one
 * that never existed, is left alone, so callers can repeat this on every start. An update
 * written after the read stays uncovered until the next call.
 */
export const retireRelayDocument = async (input: {
  space: SyncSpace;
  documentId: string;
  relay: Pick<DocumentRelay, "read" | "replace" | "state" | "bridge">;
}) => {
  if (input.relay.bridge?.upgraded()) {
    const { state, lastSequence } = await input.relay.read(Number.MAX_SAFE_INTEGER);
    if (!state && lastSequence === 0) return "absent";
    if (
      !state ||
      state.through !== lastSequence ||
      !isEmptySummary(await openSummary(input.space, input.documentId, state))
    )
      return "frozen";
    const bytes = await openState(input.space, input.documentId, state, await input.relay.state(state));
    if (bytes.length !== emptyState.length || !bytes.every((byte, i) => byte === emptyState[i])) return "frozen";
    await input.relay.bridge.complete(lastSequence);
    return "retired";
  }
  // A device that replaced the state between the read and the replacement makes it stale.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { state, lastSequence } = await input.relay.read(Number.MAX_SAFE_INTEGER);
    if (!state && lastSequence === 0) return "absent";
    if (
      state &&
      state.through === lastSequence &&
      isEmptySummary(await openSummary(input.space, input.documentId, state))
    )
      return "retired";
    const replacement = await sealState(input.space, input.documentId, {
      baseStateId: state?.stateId ?? null,
      through: lastSequence,
      state: emptyState,
      summary: emptySummary,
      blobIds: [],
    });
    if (await input.relay.replace(replacement)) return "retired";
  }
  throw new Error("Another device keeps replacing the document");
};
