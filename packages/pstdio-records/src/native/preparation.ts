import type { Change, Save } from "../core/types";
import type { Store } from "../store/store";
import { nativeHash } from "./binding";
import { classifyNativeIntentAsync } from "./classifier";
import { completeNativeSave } from "./completion";
import { captureNativeConditions, needsNativeConditionWitness } from "./condition-witness";
import { verifyNativeContext } from "./context";
import { NativeGraphError } from "./graph";
import type { NativeSourceAdmission } from "./host-turn";
import { nativeFieldAddress, nativeRows, readNative } from "./metadata";
import type { NativeContext, NativeReceipt, NativeSigner, NativeTransition } from "./metadata-types";
import { prepareNativeRequirements } from "./open";
import { captureNativeOriginProofs, prepareNativeOriginProofs } from "./origin-proof";
import { nativeOrigins } from "./origins";
import { nativePreparationGuard, nativeRepresentationIdentity } from "./preparation-guard";
import { prepareNativeRawDependencies } from "./raw-dependencies";
import { prepareNativeRepresentation } from "./represented";
import type { NativeResources } from "./resources";
import { NativeProofUnavailable } from "./resources";
import { nativeSaveIdentity } from "./save-identity";
import { NativeSourceUnavailable, pendingFieldGraph, snapshotNativeField } from "./snapshot";

export interface NativeSubmitInput {
  admission: NativeSourceAdmission;
  context: NativeContext;
  update: string;
  signer: NativeSigner;
  memberSequence: number;
  changes?: Change[];
  conditional?: boolean;
  actor?: string;
  base?: number;
  signal?: AbortSignal;
}
export const nativeIntentId = (input: Pick<NativeSubmitInput, "context" | "memberSequence">) =>
  nativeHash(JSON.stringify([input.context.lineageId, input.memberSequence]));

export const nativeOriginalSave = (input: NativeSubmitInput, id: string, device: string, at: number, base: number) => {
  const { binding } = input.context;
  const changes = structuredClone(input.changes ?? []);
  let target = changes.find((change) => change.id === binding.itemId && change.kind === binding.kind);
  if (!target) {
    target = { id: binding.itemId, kind: binding.kind };
    changes.push(target);
  }
  if (target.del || target.text?.[binding.path])
    throw new NativeSourceUnavailable("The native frame owns its declared field edit");
  target.text = { ...target.text, [binding.path]: input.update };
  const save: Save = {
    id,
    device,
    base: input.base ?? base,
    changes,
    at,
    ...(input.conditional && { conditional: true }),
    ...(input.actor !== undefined && { actor: input.actor }),
  };
  return save;
};

const conditions = (store: Store, save: Save) =>
  needsNativeConditionWitness(save) ? captureNativeConditions(store, save) : undefined;

const sourceBlock = (snapshot: ReturnType<typeof snapshotNativeField>) => {
  if (snapshot.readiness.kind === "ready") return undefined;
  return {
    kind: "blocked" as const,
    disposition: snapshot.readiness.kind === "retired" ? ("retired" as const) : ("held" as const),
    reason: snapshot.readiness.reason,
  };
};

const assertSequence = (sequence: number) => {
  if (!Number.isSafeInteger(sequence) || sequence < 1)
    throw new NativeSourceUnavailable("Native member sequence must be a positive safe integer");
};

const resolveTransitions = async (rows: (NativeTransition | undefined)[], resources: NativeResources) => {
  const graphs: string[] = [];
  for (const row of rows) {
    if (!row) throw new NativeProofUnavailable(new Error("Native transition proof is missing"));
    graphs.push(await resources.existingGraphAsync(row.oldAccepted));
  }
  return graphs;
};

const captureAuthor = (store: Store, device: string, input: NativeSubmitInput, at: number) => {
  assertSequence(input.memberSequence);
  const verified = verifyNativeContext(store, device, input.context, input.signer);
  const { binding } = input.context;
  const intentId = nativeIntentId(input);
  const previous = readNative(store, "native-intent", input.context.lineageId, intentId);
  if (previous && previous.rawHash !== nativeHash(input.update))
    throw new NativeSourceUnavailable("A native sequence cannot identify a different frame");
  const original = nativeOriginalSave(
    input,
    `${device}:n:${intentId}`,
    device,
    previous?.originalAt ?? at,
    verified.basis.position,
  );
  if (previous && nativeSaveIdentity(original).saveHash !== previous.original.saveHash)
    throw new NativeSourceUnavailable("A native sequence cannot identify a different atomic request");
  // Capture this read set together, before any file preparation can yield to ordinary Core work.
  const snapshot = snapshotNativeField(store, binding, original.changes);
  const guard = nativePreparationGuard(store, verified, intentId, snapshot.pending);
  const originalWitness = conditions(store, original);
  const oldRequirements = verified.basis.requirements.map((id) =>
    readNative(store, "native-requirement", binding.itemId, id),
  );
  const origins = nativeOrigins(store, binding.itemId, verified.lineage.id);
  const originProofs = captureNativeOriginProofs(store, origins, binding.itemId, nativeFieldAddress(binding));
  const priorIntents = [...nativeRows(store, "native-intent", verified.lineage.id)]
    .filter((row) => row.sequence < input.memberSequence)
    .sort((a, b) => a.sequence - b.sequence);
  const oldTransitions = verified.lineage.transitions.map((id) =>
    readNative(store, "native-transition", nativeFieldAddress(binding), id),
  );
  const latest = verified.lineage.latestCarrier
    ? readNative(store, "native-carrier", verified.lineage.latestCarrier, verified.lineage.latestCarrier)
    : undefined;
  return {
    verified,
    previous,
    original,
    snapshot,
    guard,
    originalWitness,
    oldRequirements,
    oldTransitions,
    latest,
    origins,
    originProofs,
    priorIntents,
  };
};

export const prepareNativeAuthor = async (
  store: Store,
  device: string,
  input: NativeSubmitInput,
  resources: NativeResources,
  at: number,
) => {
  const {
    verified,
    previous,
    original,
    snapshot,
    guard,
    originalWitness,
    oldRequirements,
    oldTransitions,
    latest,
    origins,
    originProofs,
    priorIntents,
  } = captureAuthor(store, device, input, at);
  const { binding } = input.context;
  if (previous) resources.existingBody(previous.original);
  const rawFrame = await resources.raw(input.update);
  const originalBody = previous?.original ?? (await resources.body(original));
  const originalCondition =
    previous?.originalCondition ?? (originalWitness && (await resources.condition(originalWitness)));
  const checkpoint = {
    input,
    previous,
    original,
    originalBody,
    originalCondition,
    rawFrame,
    snapshot: { token: snapshot.token },
    guard,
    resources,
  };
  const blocked = sourceBlock(snapshot);
  if (blocked) return { ...blocked, ...checkpoint };
  if (latest?.phase === "retained") return { kind: "unknown" as const, ...checkpoint };
  try {
    if (originalCondition) resources.existingCondition(originalCondition);
    const basisGraph = await resources.existingGraphAsync(verified.basis.graph);
    const transitions = await resolveTransitions(oldTransitions, resources);
    const requirements = await prepareNativeRequirements(resources, snapshot, verified.source.id);
    const completionRequirements = [];
    for (const fresh of requirements) {
      const row = readNative(store, "native-requirement", binding.itemId, fresh.id) ?? fresh;
      completionRequirements.push({ row, graph: await resources.existingGraphAsync(fresh.graph) });
    }
    const frames = priorIntents.map((intent) => {
      resources.existingBody(intent.original);
      return resources.existingRaw(intent.rawFrame);
    });
    frames.push(input.update);
    const catalogue = await prepareNativeOriginProofs(originProofs, verified, resources, input.signer);
    const proof = await prepareNativeRawDependencies({
      basis: basisGraph,
      accepted: [snapshot.canonical, ...transitions],
      frames,
      writer: input.context.writer.clientID,
      basisRequirements: oldRequirements,
      origins,
      catalogue,
      completionRequirements,
      resources,
    });
    const raw = proof.raw;
    const draft = await resources.graph(raw);
    const initial = completeNativeSave(store, device, snapshot.pending, original, binding, raw);
    const represented = await prepareNativeRepresentation(
      store,
      snapshot,
      initial.save,
      resources,
      verified.source.id,
      transitions,
      (receipt) => input.signer.verify<NativeReceipt>(receipt),
    );
    const planned = represented
      ? completeNativeSave(store, device, snapshot.pending, original, binding, raw, represented.candidate)
      : initial;
    const completed = pendingFieldGraph(planned.save, binding);
    if (!completed) throw new NativeProofUnavailable(new Error("Completed native field is missing"));
    const witness = conditions(store, planned.save);
    const body = await resources.body(planned.save);
    const graph = await resources.graph(completed);
    const condition = witness && (await resources.condition(witness));
    const classified = await classifyNativeIntentAsync(
      {
        basis: verified.basis,
        basisGraph,
        lineage: verified.lineage,
        canonical: snapshot.canonical,
        raw,
        completed,
        originalRequirements: [...proof.originalRequirements],
        completionRequirements,
        producerGraphs: snapshot.producers.map(({ graph }) => graph),
        pendingIds: new Set(snapshot.pending.flatMap(({ save }) => [save.id, ...(save.supersedes ?? [])])),
        trustedTransitions: transitions,
        represented,
      },
      resources.views,
      resources.signal,
    );
    return {
      kind: "prepared" as const,
      ...checkpoint,
      draft,
      raw,
      body,
      graph,
      condition,
      requirements: [
        ...new Map(
          [...requirements, ...proof.originalRequirements.map(({ row }) => row)].map((row) => [row.id, row]),
        ).values(),
      ],
      originalRequirementIds: proof.originalRequirements.map(({ row }) => row.id),
      completionRequirementIds: proof.completionRequirements
        .map(({ row }) => row.id)
        .filter((id) => !proof.originalRequirements.some(({ row }) => row.id === id)),
      classified,
      represented: represented && nativeRepresentationIdentity(represented.candidate),
    };
  } catch (error) {
    if (!(error instanceof NativeProofUnavailable) && !(error instanceof NativeGraphError)) throw error;
    return { kind: "unknown" as const, ...checkpoint };
  } finally {
    // Only ref pins and the actual request/raw completion input survive into the final SQL boundary.
    resources.views.clear();
  }
};

export type NativeAuthorPreparation = Awaited<ReturnType<typeof prepareNativeAuthor>>;
export type PreparedNativeAuthor = Extract<NativeAuthorPreparation, { kind: "prepared" }>;
