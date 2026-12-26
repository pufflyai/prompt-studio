import { cutoverProject, serviceAddress } from "pst-sync/relay";
import { type CutoverResult, type StateInfo, sequenceSchema, syncIdSchema } from "pst-sync-contracts";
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

const resumeFoundation = async (input: StateInput, legacy: ConvertedSpace, state: StateInfo) => {
  const meta = input.replica.meta();
  // A crash can leave the founder's durable adoption ahead of marker cleanup.
  // Normal catch-up will read any newer peer compaction once the marker is cleared.
  if (meta.epoch === 1 && legacy.foundingStateId && meta.manifest === legacy.foundingStateId) return true;
  // A previous attempt can have won the CAS but lost its reply. A different
  // foundation must pass the full converted-peer check before adopting its pages.
  if (state.stateId !== legacy.foundingStateId) return adoptLatestState(input, state, "converted-peer");
  return adoptLatestState(input, state, true);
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
    if (!(await resumeFoundation(input, legacy, remote.state))) return false;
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
