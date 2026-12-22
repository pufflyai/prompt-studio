import {
  nativeHash,
  observeNativePublication,
  type PageRecord,
  prepareNativePublishIntents,
  type RecordState,
} from "pstdio-records";
import type { StateInput } from "./latest-state";
import type { Manifest } from "./wire";

/** Local evidence only. This adds neither a relay marker nor a second publication protocol. */
export const prepareNativeReset = (
  input: StateInput,
  manifest: Manifest,
  stateId: string,
  bytes: Uint8Array,
  records: PageRecord[],
) => {
  return prepareNativePublishIntents(
    input.replica.store,
    input.replica.opts.nativeEvidence,
    {
      stateId,
      epoch: manifest.epoch,
      manifest,
      manifestBytesHash: nativeHash(bytes),
      records(ids) {
        const wanted = new Set(ids);
        const found = new Map(
          records
            .filter((record) => wanted.has(record.id))
            .map((record) => [record.id, { ...record, canon: null, vdeleted: record.deleted } satisfies RecordState]),
        );
        return new Map(ids.map((id) => [id, found.get(id)]));
      },
    },
    input.signal,
  );
};

export const recordNativeReset = async (
  input: StateInput,
  prepared: Awaited<ReturnType<typeof prepareNativeReset>>,
  phase: "reported-won" | "not-won",
) => {
  if (!prepared) return;
  for (const intent of prepared.intents)
    observeNativePublication(input.replica.store, intent, {
      phase,
      stateId: intent.targetStateId,
      targetDigest: prepared.targetDigest,
    });
  await input.replica.store.durable();
};
