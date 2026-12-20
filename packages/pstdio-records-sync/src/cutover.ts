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

const completeness = (legacy: ConvertedSpace, heads: CutoverResult) => {
  const frozen = new Map<string, number>();
  for (const head of heads.documents) {
    if (head.spaceOwner !== legacy.spaceOwner) continue;
    if (frozen.has(head.documentId)) return "invalid";
    frozen.set(head.documentId, head.lastSequence);
  }
  const seen = new Set<string>();
  let complete = true;
  for (const owner of legacy.owners) {
    if (seen.has(owner.documentId)) return "invalid";
    seen.add(owner.documentId);
    const head = frozen.get(owner.documentId);
    if (head !== undefined && owner.after > head) return "invalid";
    if (owner.skipped || head !== owner.after) complete = false;
  }
  if (complete && frozen.size === seen.size) return "complete";
  return JSON.stringify([legacy, Array.from(frozen).sort(([a], [b]) => (a < b ? -1 : 1))]);
};

// An explicit decision applies once to this connection, cursor and frozen head set.
// It cannot authorize publication into a different space or replace a competing founder.
export const prepareConvertedSpace = async (
  input: StateInput,
  token: () => Promise<string>,
  confirmIncomplete?: (snapshot: string) => boolean,
) => {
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
    // The replica checks the full first-epoch pages against the converted canonical
    // values and histories. Compaction retains stamps needed to protect newer writes.
    if (remote.state.stateId !== legacy.foundingStateId) {
      return adoptLatestState(input, remote.state, "converted-peer");
    }
    // A previous attempt can have won the CAS but lost its reply.
    if (meta.manifest !== remote.state.stateId) await adoptLatestState(input, remote.state, true);
  } else {
    if (remote.lastSequence !== 0 || meta.epoch !== 0 || meta.joined) return false;
    const state = completeness(legacy, heads);
    if (state === "invalid" || (state !== "complete" && !confirmIncomplete?.(state))) return false;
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
