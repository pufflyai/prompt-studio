import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { nativeHash } from "./binding";
import type { nativeCoalescingCandidate } from "./coalescing";
import type { verifyNativeContext } from "./context";
import { nativeFieldAddress, readNative } from "./metadata";
import { nativeOriginIdentity, nativeOrigins } from "./origins";
import { nativeSaveIdentity } from "./save-identity";
import { nativeTerminalRecord } from "./terminal";

/** Small metadata facts only. Original/complete/accepted graph payloads are never copied here. */
export const nativePreparationGuard = (
  read: StoreReadView,
  verified: ReturnType<typeof verifyNativeContext>,
  intentId: string,
  pending: PendingEntry[],
) => {
  const { source, lineage, basis } = verified;
  const intent = readNative(read, "native-intent", lineage.id, intentId);
  const carrierIds = [
    ...new Set([lineage.latestCarrier, intent?.carrierId].filter((id) => id !== null && id !== undefined)),
  ];
  const pendingIds = new Set(pending.flatMap(({ save }) => [save.id, ...(save.supersedes ?? [])]));
  const originalRequirements = [
    ...new Set([...basis.requirements, ...(intent?.requirements ?? []), ...lineage.completionRequirements]),
  ].map((id) => {
    const row = readNative(read, "native-requirement", source.binding.itemId, id);
    const pending = row ? [row.producer, ...row.aliases].some((id) => pendingIds.has(id)) : false;
    return { row, pending };
  });
  return nativeHash(
    JSON.stringify({
      source,
      lineage,
      basis,
      intent,
      carriers: carrierIds.map((id) => readNative(read, "native-carrier", id, id)),
      terminal: nativeTerminalRecord(read, source.binding),
      originalRequirements,
      origins: nativeOrigins(read, source.binding.itemId, lineage.id).map((origin) => {
        const identity = nativeOriginIdentity(origin);
        return {
          origin,
          producers: origin.requirementIds.map((id) => {
            const requirement = readNative(read, "native-requirement", source.binding.itemId, id);
            return requirement && readNative(read, "native-carrier", requirement.producer, requirement.producer);
          }),
          baseline: identity && readNative(read, "native-basis", nativeFieldAddress(source.binding), identity.baseline),
          view: identity && readNative(read, "native-basis", nativeFieldAddress(source.binding), identity.view),
        };
      }),
    }),
  );
};

export const nativeRepresentationIdentity = (candidate: NonNullable<ReturnType<typeof nativeCoalescingCandidate>>) =>
  nativeHash(
    JSON.stringify({
      previous: nativeSaveIdentity(candidate.previous.save).saveHash,
      batch: candidate.previous.batch,
      replacement: nativeSaveIdentity(candidate.save).saveHash,
      carrier: candidate.carrier,
    }),
  );
