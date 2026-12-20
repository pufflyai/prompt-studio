import { NativeDocumentRoomError } from "pst-api-contracts";
import type { createNativeFieldSessions } from "./field-sessions";

type Fields = ReturnType<typeof createNativeFieldSessions>;

// The room serializes operations. Only the response to a durable submission
// advances the retry cursor. Incoming peers may also trigger a snapshot.
export const openRecordEditor = async (fields: Fields, request: Omit<Parameters<Fields["open"]>[0], "context">) => {
  const session = await fields.open(request);
  const { context } = session.initial;
  const seedId = context.binding.lifetime;
  let next = session.next;
  const snapshot = async (sequence = next) => {
    const value = await session.snapshot(context);
    if (value.kind !== "snapshot" || value.disposition !== "active")
      throw new NativeDocumentRoomError("missing_history", "The original editor history needs recovery");
    return {
      state: new Uint8Array(Buffer.from(value.state, "base64")),
      seedId,
      sourceSeedId: seedId,
      generation: seedId,
      revision: sequence - 1,
      recordEditor: {
        writerId: context.writer.clientID,
        resume: session.proof(sequence),
        family: context.family,
        exposure: value.exposureBasis,
      },
    };
  };
  return {
    snapshot: () => snapshot(),
    async submit(update: Uint8Array) {
      const result = await session.submit({
        context,
        memberSequence: next,
        update: Buffer.from(update).toString("base64"),
      });
      if (result.kind !== "ready")
        throw new NativeDocumentRoomError("missing_history", "The original editor frame needs recovery");
      const reply = await snapshot(next + 1);
      next++;
      return reply;
    },
    release: session.release,
  };
};
