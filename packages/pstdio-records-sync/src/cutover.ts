import { cutoverProject, serviceAddress } from "pstdio-sync/relay";
import { type CutoverResult, sequenceSchema, syncIdSchema } from "pstdio-sync-contracts";
import { z } from "zod";
import { adoptLatestState, publishLatestState, type StateInput } from "./latest-state";

// Only the verified importer can supply this marker. Missing, foreign or incomplete metadata
// must never let ordinary join turn an old canonical copy into fresh edits.
const convertedSpace = z.object({
  state: z.literal("converted"),
  projectId: z.string().min(1),
  spaceOwner: z.string().min(1).nullable(),
  origin: z.string().min(1),
  owners: z.array(z.object({ documentId: syncIdSchema, after: sequenceSchema, skipped: z.boolean() })),
  foundingStateId: syncIdSchema.optional(),
});
type ConvertedSpace = z.infer<typeof convertedSpace>;

const complete = (legacy: ConvertedSpace, heads: CutoverResult) => {
  const frozen = new Map<string, number>();
  for (const head of heads.documents) {
    if (head.spaceOwner !== legacy.spaceOwner) continue;
    if (frozen.has(head.documentId)) return false;
    frozen.set(head.documentId, head.lastSequence);
  }
  for (const owner of legacy.owners) {
    if (owner.skipped || frozen.get(owner.documentId) !== owner.after) return false;
    frozen.delete(owner.documentId);
  }
  return frozen.size === 0;
};

export const prepareConvertedSpace = async (input: StateInput, token: () => Promise<string>) => {
  const { replica, space, origin, signal } = input;
  const meta = replica.meta();
  if (!meta.legacy) return true;
  const parsed = convertedSpace.safeParse(meta.legacy);
  if (!parsed.success || input.readOnly || meta.quarantined.length) return false;
  const legacy = parsed.data;
  if (
    legacy.projectId !== space.projectId ||
    legacy.spaceOwner !== space.spaceOwner ||
    legacy.origin !== serviceAddress(origin)
  )
    return false;
  const heads = await cutoverProject({ origin, projectId: space.projectId, signal, token });
  const remote = await input.relay.read(0);
  signal.throwIfAborted();
  if (remote.state) {
    // Only the original founding pages can prove an identical base. Compacted or
    // divergent copies require per-path reconciliation and recovery before switching.
    if (remote.state.stateId !== legacy.foundingStateId) {
      if (remote.state.through !== 0) return false;
      return adoptLatestState(input, remote.state, "converted-peer");
    }
    // A previous attempt can have won the CAS but lost its reply.
    if (meta.manifest !== remote.state.stateId) await adoptLatestState(input, remote.state, true);
  } else {
    if (remote.lastSequence !== 0 || !complete(legacy, heads) || meta.epoch !== 0 || meta.joined) return false;
    // The reset publishes canonical pages only. Keep the pending queue for the ordinary
    // send loop and persist the attempt identity before the relay can accept it.
    const won = await publishLatestState(input, null, true, async (foundingStateId) => {
      replica.store.commit({ meta: { legacy: { ...meta.legacy, foundingStateId } } });
      await replica.store.durable();
    });
    if (!won) return false;
  }
  replica.store.commit({ meta: { legacy: null, joined: true } });
  await replica.store.durable();
  return true;
};
