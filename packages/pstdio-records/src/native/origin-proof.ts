import type { StoreReadView } from "../store/store";
import { nativeBindingKey } from "./binding";
import { nativeBasisPayload } from "./context";
import { mergeNativeGraphs } from "./graph";
import { readNative } from "./metadata";
import type {
  NativeBasis,
  NativeLineage,
  NativeOrigin,
  NativeRequirement,
  NativeSigner,
  NativeSource,
} from "./metadata-types";
import { nativeOriginIdentity } from "./origins";
import { NativeProofUnavailable, type NativeResources } from "./resources";
import { pendingFieldGraph } from "./snapshot";

interface OriginLookup {
  basis(id: string): NativeBasis | undefined;
  requirement(id: string): NativeRequirement | undefined;
}
export const captureNativeOriginRows = (origins: readonly NativeOrigin[], lookup: OriginLookup) => {
  const entries = origins.map((origin) => ({ origin, identity: nativeOriginIdentity(origin) }));
  const bases = new Map<string, NativeBasis | undefined>();
  const requirements = new Map<string, NativeRequirement | undefined>();
  for (const { identity } of entries) {
    if (!identity) continue;
    for (const id of [identity.baseline, identity.view]) if (!bases.has(id)) bases.set(id, lookup.basis(id));
    for (const id of bases.get(identity.view)?.requirements ?? [])
      if (!requirements.has(id)) requirements.set(id, lookup.requirement(id));
  }
  return { entries, bases, requirements };
};
export const captureNativeOriginProofs = (
  read: StoreReadView,
  origins: readonly NativeOrigin[],
  itemId: string,
  address: string,
) =>
  captureNativeOriginRows(origins, {
    basis: (id) => readNative(read, "native-basis", address, id),
    requirement: (id) => readNative(read, "native-requirement", itemId, id),
  });
type Capture = ReturnType<typeof captureNativeOriginRows>;
interface OriginOwner {
  source: NativeSource;
  lineage: NativeLineage;
  basis: NativeBasis;
}
const missing = () => new NativeProofUnavailable(new Error("Original exposure provenance is unavailable"));

const assertBasis = (row: NativeBasis, owner: OriginOwner) => {
  if (
    row.sourceId !== owner.source.id ||
    row.localAuthorityId !== owner.source.localAuthorityId ||
    nativeBindingKey(row.binding) !== nativeBindingKey(owner.source.binding) ||
    JSON.stringify(row.canonical) !== JSON.stringify(owner.basis.canonical)
  )
    throw missing();
};
const originFacts = (entry: Capture["entries"][number], captured: Capture, owner: OriginOwner) => {
  const { origin, identity } = entry;
  if (!identity) throw missing();
  const baseline = captured.bases.get(identity.baseline);
  const view = captured.bases.get(identity.view);
  const row = captured.requirements.get(identity.requirement);
  if (!baseline || !view || !row) throw missing();
  assertBasis(baseline, owner);
  assertBasis(view, owner);
  if (
    origin.localAuthorityId !== owner.source.localAuthorityId ||
    nativeBindingKey(origin.binding) !== nativeBindingKey(owner.source.binding) ||
    identity.lineage !== owner.lineage.id ||
    identity.source !== owner.source.id ||
    identity.family !== owner.lineage.familyHash ||
    identity.producer !== origin.producer ||
    origin.producer !== row.producer ||
    identity.body !== row.body.saveHash ||
    identity.graph !== row.graph.file.sha256 ||
    identity.baselineMac !== baseline.mac ||
    identity.viewMac !== view.mac ||
    view.requirements[identity.ordinal] !== row.id ||
    JSON.stringify(origin.requirementIds) !== JSON.stringify([row.id]) ||
    JSON.stringify(origin.aliases) !== JSON.stringify(row.aliases)
  )
    throw missing();
  return { origin, identity, baseline, view, row };
};

export const verifyNativeOriginProofs = (captured: Capture, owner: OriginOwner, signer: NativeSigner) => {
  const verified = new Set<string>();
  for (const entry of captured.entries) {
    const facts = originFacts(entry, captured, owner);
    for (const row of [facts.baseline, facts.view])
      if (!verified.has(row.id)) {
        const payload = nativeBasisPayload(row, owner.source.generation);
        if (JSON.stringify(signer.verify({ body: JSON.stringify(payload), mac: row.mac })) !== JSON.stringify(payload))
          throw missing();
        verified.add(row.id);
      }
  }
};

/** Ordered hooks read these already-installed Core rows without acquiring a protected signer. */
export const readNativeOriginProofs = (captured: Capture, owner: OriginOwner, resources: NativeResources) => {
  const graphs = new Map<string, string>();
  const readRequirement = (row: NativeRequirement | undefined) => {
    if (
      !row ||
      row.localAuthorityId !== owner.source.localAuthorityId ||
      nativeBindingKey(row.binding) !== nativeBindingKey(owner.source.binding)
    )
      throw missing();
    let graph = graphs.get(row.id);
    if (!graph) {
      const body = resources.existingBody(row.body);
      graph = resources.existingGraph(row.graph);
      const actual = pendingFieldGraph(body, row.binding);
      if (
        body.id !== row.producer ||
        JSON.stringify(body.supersedes ?? []) !== JSON.stringify(row.aliases) ||
        !actual ||
        resources.views.normalize(actual).digest !== row.graph.digest
      )
        throw missing();
      graphs.set(row.id, graph);
    }
    return { row, graph };
  };
  return captured.entries.map((entry) => {
    const facts = originFacts(entry, captured, owner);
    const baseline = resources.existingGraph(facts.baseline.graph);
    const view = resources.existingGraph(facts.view.graph);
    const prefix = facts.view.requirements
      .slice(0, facts.identity.ordinal)
      .map((id) => readRequirement(captured.requirements.get(id)));
    return {
      ...facts,
      ...readRequirement(facts.row),
      before: mergeNativeGraphs([baseline, ...prefix.map((row) => row.graph)]),
      support: [
        { ref: facts.baseline.graph, state: baseline },
        { ref: facts.view.graph, state: view },
        ...prefix.map(({ row, graph }) => ({ ref: row.graph, state: graph })),
      ],
    };
  });
};
export type ResolvedNativeOrigin = ReturnType<typeof readNativeOriginProofs>[number];

export const prepareNativeOriginProofs = async (
  captured: Capture,
  owner: OriginOwner,
  resources: NativeResources,
  signer: NativeSigner,
) => {
  verifyNativeOriginProofs(captured, owner, signer);
  const graphs = new Map<string, { row: NativeRequirement; graph: string }>();
  const resolve = async (row: NativeRequirement | undefined) => {
    if (
      !row ||
      row.localAuthorityId !== owner.source.localAuthorityId ||
      nativeBindingKey(row.binding) !== nativeBindingKey(owner.source.binding)
    )
      throw missing();
    const known = graphs.get(row.id);
    if (known) return known;
    const body = resources.existingBody(row.body);
    const graph = await resources.existingGraphAsync(row.graph);
    const actual = pendingFieldGraph(body, row.binding);
    if (
      body.id !== row.producer ||
      JSON.stringify(body.supersedes ?? []) !== JSON.stringify(row.aliases) ||
      !actual ||
      (await resources.views.normalizeAsync(actual)).digest !== row.graph.digest
    )
      throw missing();
    const result = { row, graph };
    graphs.set(row.id, result);
    return result;
  };
  const result = [];
  for (const entry of captured.entries) {
    const facts = originFacts(entry, captured, owner);
    const baseline = await resources.existingGraphAsync(facts.baseline.graph);
    const view = await resources.existingGraphAsync(facts.view.graph);
    const prefix = [];
    for (const id of facts.view.requirements.slice(0, facts.identity.ordinal))
      prefix.push(await resolve(captured.requirements.get(id)));
    result.push({
      ...facts,
      ...(await resolve(facts.row)),
      before: mergeNativeGraphs([baseline, ...prefix.map((row) => row.graph)]),
      support: [
        { ref: facts.baseline.graph, state: baseline },
        { ref: facts.view.graph, state: view },
        ...prefix.map(({ row, graph }) => ({ ref: row.graph, state: graph })),
      ],
    });
  }
  return result;
};
