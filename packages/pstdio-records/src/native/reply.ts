import { readModelClock } from "../read-models/storage-state";
import type { Store } from "../store/store";
import { nativeHash } from "./binding";
import { verifyNativeContext } from "./context";
import { nativeFieldAddress, nativeRows, readNative } from "./metadata";
import type { NativeSubmitInput } from "./preparation";
import { nativeIntentId } from "./preparation";
import { nativePreparationGuard } from "./preparation-guard";
import { nativeReadToken } from "./snapshot";

/** Actual stored identities, not the previously computed decision or a receipt summary. */
export const nativeReplyWitness = (read: Store, device: string, input: NativeSubmitInput) => {
  const verified = verifyNativeContext(read, device, input.context, input.signer);
  const pending = read.pending();
  return nativeHash(
    JSON.stringify({
      guard: nativePreparationGuard(read, verified, nativeIntentId(input), pending),
      token: nativeReadToken(read, input.context.binding, pending, input.changes),
      transitions: verified.lineage.transitions.map((id) =>
        readNative(read, "native-transition", nativeFieldAddress(input.context.binding), id),
      ),
      requirements: [...nativeRows(read, "native-requirement", input.context.binding.itemId)],
      clock: readModelClock(read.idx.db),
      meta: { epoch: read.meta().epoch, manifest: read.meta().manifest },
    }),
  );
};
