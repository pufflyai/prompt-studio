import type { Store, StoreReadView } from "../store/store";
import { type NativeEvidenceScope, nativeHash } from "./binding";
import type { NativeEvidenceFiles } from "./evidence-files";
import { NativeOverlay, nativeFieldAddress, readNative } from "./metadata";
import type { NativePublishIntent } from "./metadata-types";
import { captureNativePublication, type NativePublicationTarget } from "./publication-snapshot";
import { NativeProofUnavailable, NativeResources } from "./resources";
import { prepareNativeScopeWitness } from "./transition-witness";

class PublicationReadSetChanged extends Error {}

const frozenTarget = (
  target: NativePublicationTarget,
  targetById: ReturnType<typeof captureNativePublication>["targetById"],
) => ({
  ...target,
  records(ids: readonly string[]) {
    return new Map(
      ids.map((id) => {
        if (!targetById.has(id)) throw new PublicationReadSetChanged();
        return [id, targetById.get(id) ?? undefined] as const;
      }),
    );
  },
});

const publicationLease = (
  store: Store,
  owners: NativeResources[],
  target: NativePublicationTarget,
  readToken: string,
  intents: NativePublishIntent[],
  targetDigest: string,
) => ({
  intents: structuredClone(intents),
  targetDigest,
  assertCurrent() {
    for (const owner of owners) owner.assertActive();
    return snapshotCurrent(store, target, readToken);
  },
  release() {
    // Keep the retired owners so later capability checks cannot bypass their closed state.
    for (const owner of owners) owner.release();
  },
});

const snapshotCurrent = (read: StoreReadView, target: NativePublicationTarget, token: string) => {
  try {
    return captureNativePublication(read, target).token === token;
  } catch (error) {
    if (error instanceof PublicationReadSetChanged) return false;
    throw error;
  }
};

const prepareScope = async (
  captured: ReturnType<typeof captureNativePublication>,
  sourceId: string,
  scope: NativeEvidenceScope,
  resources: NativeResources,
) => {
  const stateId = captured.targetValue.stateId;
  if (!stateId) throw new Error("A native publication must identify an actual target state");
  const { oldAccepted, conditions, snapshot, current } = await prepareNativeScopeWitness(
    captured,
    sourceId,
    scope,
    resources,
  );
  return {
    format: 1,
    type: "native-publish-intent",
    id: nativeHash(JSON.stringify([sourceId, captured.targetDigest, captured.token])),
    revision: 1,
    binding: scope.field,
    localAuthorityId: scope.localAuthorityId,
    sourceId,
    targetStateId: stateId,
    targetEpoch: captured.targetValue.epoch,
    targetDigest: captured.targetDigest,
    previousEpoch: captured.previous.epoch,
    previousSequence: captured.previous.sequence,
    readToken: captured.token,
    snapshot,
    oldAccepted,
    conditions,
    carrierIds: current.map(({ carrier }) => carrier.id),
    phase: "prepared",
  } satisfies NativePublishIntent;
};

/** Durable before external replace. An error after that CAS is never treated as an atomic rollback. */
export const prepareNativePublishIntents = async (
  store: Store,
  files: NativeEvidenceFiles | undefined,
  target: NativePublicationTarget,
  signal: AbortSignal,
) => {
  const owned = { ...target, manifest: structuredClone(target.manifest) };
  for (;;) {
    signal.throwIfAborted();
    const captured = captureNativePublication(store, owned);
    if (!captured.scopes.size) return undefined;
    if (!files) throw new NativeProofUnavailable(new Error("Native publication requires its existing file owner"));
    const frozen = frozenTarget(owned, captured.targetById);
    const owners: NativeResources[] = [];
    let returned = false;
    try {
      const intents: NativePublishIntent[] = [];
      for (const [sourceId, scope] of captured.scopes) {
        signal.throwIfAborted();
        const resources = new NativeResources(files, scope.field, scope.localAuthorityId, signal);
        owners.push(resources);
        intents.push(await prepareScope(captured, sourceId, scope, resources));
      }
      for (const owner of owners) owner.views.clear();
      const stored = store.plan("commit", (read) => {
        for (const owner of owners) owner.assertActive();
        if (!snapshotCurrent(read, frozen, captured.token)) return { batch: {}, value: undefined };
        const overlay = new NativeOverlay(read);
        const actual = intents.map((intent) => {
          const previous = overlay.get("native-publish-intent", nativeFieldAddress(intent.binding), intent.id);
          if (
            previous &&
            (previous.snapshot.sha256 !== intent.snapshot.sha256 || previous.targetDigest !== intent.targetDigest)
          )
            throw new Error("Native publication identity identifies a different snapshot");
          if (!previous) overlay.put(intent);
          return previous ?? intent;
        });
        return { batch: overlay.patch(), value: actual };
      });
      if (!stored) continue;
      await store.durable();
      for (const owner of owners) owner.assertActive();
      returned = true;
      return publicationLease(store, owners, frozen, captured.token, stored, captured.targetDigest);
    } finally {
      if (!returned) for (const owner of owners) owner.release();
    }
  }
};

/** Actual external facts may be recorded even when current local source data has since changed. */
export const observeNativePublication = (
  store: Store,
  intent: NativePublishIntent,
  observation: { phase: "reported-won" | "observed-won" | "not-won"; stateId: string; targetDigest: string },
) =>
  store.plan("commit", (read) => {
    const current = readNative(read, "native-publish-intent", nativeFieldAddress(intent.binding), intent.id);
    if (!current || current.targetStateId !== observation.stateId || current.targetDigest !== observation.targetDigest)
      throw new Error("Native publication observation identifies a different target");
    // A later uncertain attempt cannot overwrite an already recorded genuine publication fact.
    if ((current.phase === "reported-won" || current.phase === "observed-won") && observation.phase === "not-won")
      return { batch: {}, value: current };
    const overlay = new NativeOverlay(read);
    const next = { ...current, revision: current.revision + 1, phase: observation.phase };
    overlay.put(next);
    return { batch: overlay.patch(), value: next };
  });
