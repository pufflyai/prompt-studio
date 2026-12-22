import * as Y from "yjs";
import type { ResolvedNativeRequirement } from "./classifier";
import { createFrameReplay, validateNativeFrameAsync } from "./frame";
import { mergeNativeGraphs, nativeStateBytes, normalizeNativeGraph } from "./graph";
import type { NativeGraphReference, NativeOrigin, NativeRequirement } from "./metadata-types";
import type { ResolvedNativeOrigin } from "./origin-proof";
import type { NativeResources } from "./resources";
import { NativeProofUnavailable } from "./resources";
import type { NativeSpanIndex } from "./span-index";

export interface NativeRawDependencyProof {
  readonly raw: string;
  readonly originalRequirements: readonly ResolvedNativeRequirement[];
  readonly completionRequirements: readonly ResolvedNativeRequirement[];
  readonly originGuards: readonly {
    originId: string;
    revision: number;
    requirementIds: readonly string[];
    baseline: { id: string; revision: number };
    view: { id: string; revision: number };
  }[];
  readonly resolutionSupport: readonly { ref: NativeGraphReference; state: string }[];
}

interface Candidate extends ResolvedNativeRequirement {
  index: NativeSpanIndex;
  before: NativeSpanIndex;
}
const extraDeletion = (
  before: NativeSpanIndex,
  candidate: NativeSpanIndex,
  captured: NativeSpanIndex,
  client: number,
  start: number,
  end: number,
) => {
  for (const part of candidate.range(client, start, end))
    if (
      part.span.deleted &&
      !before.contains(client, part.start, part.end, true) &&
      !captured.contains(client, part.start, part.end, true)
    )
      return true;
  return false;
};

const selectedDeletions = (
  before: NativeSpanIndex,
  decoded: ReturnType<typeof Y.decodeUpdate>,
  candidates: Candidate[],
) => {
  const selected: string[] = [];
  for (const [client, ranges] of decoded.ds.clients)
    for (const deletion of ranges)
      for (const candidate of candidates)
        if (
          extraDeletion(
            before,
            candidate.index,
            candidate.before,
            client,
            deletion.clock,
            deletion.clock + deletion.len,
          )
        )
          selected.push(candidate.row.id);
  return selected;
};

/** Select actual copied births, links and tombstones; availability alone selects no producer. */
const selectedClaims = (before: NativeSpanIndex, update: string, candidates: Candidate[], writer: number) => {
  const decoded = Y.decodeUpdate(nativeStateBytes(update));
  const selected = new Set(selectedDeletions(before, decoded, candidates));
  const range = (client: number, start: number, end: number) => {
    if (before.contains(client, start, end)) return;
    for (const candidate of candidates)
      for (const part of candidate.index.range(client, start, end))
        if (!before.contains(client, part.start, part.end) && !candidate.before.contains(client, part.start, part.end))
          selected.add(candidate.row.id);
  };
  for (const item of decoded.structs) {
    if (item.id.client !== writer) range(item.id.client, item.id.clock, item.id.clock + item.length);
    if (!(item instanceof Y.Item)) continue;
    for (const link of [item.origin, item.rightOrigin])
      if (link && link.client !== writer) range(link.client, link.clock, link.clock + 1);
  }
  return selected;
};

export const prepareNativeRawDependencies = async (input: {
  basis: string;
  accepted: readonly string[];
  frames: readonly string[];
  writer: number;
  basisRequirements: readonly (NativeRequirement | undefined)[];
  origins: readonly NativeOrigin[];
  catalogue: readonly ResolvedNativeOrigin[];
  completionRequirements: readonly ResolvedNativeRequirement[];
  resources: NativeResources;
}): Promise<NativeRawDependencyProof> => {
  const { resources } = input;
  const required = new Map<string, ResolvedNativeRequirement>();
  const resolve = async (row: NativeRequirement | undefined) => {
    if (!row) throw new NativeProofUnavailable(new Error("Original Native requirement is missing"));
    resources.existingBody(row.body);
    return { row, graph: await resources.existingGraphAsync(row.graph) };
  };
  for (const row of input.basisRequirements) {
    const resolved = await resolve(row);
    required.set(resolved.row.id, resolved);
  }
  const candidates: Candidate[] = [];
  const resolutionSupport = new Map<string, { ref: NativeGraphReference; state: string }>();
  for (const origin of input.catalogue) {
    candidates.push({
      row: origin.row,
      graph: origin.graph,
      index: (await resources.views.normalizeAsync(origin.graph)).index,
      before: (await resources.views.normalizeAsync(origin.before)).index,
    });
    resolutionSupport.set(origin.row.graph.file.sha256, { ref: origin.row.graph, state: origin.graph });
    for (const support of origin.support) resolutionSupport.set(support.ref.file.sha256, support);
  }
  const originalIndex = (await resources.views.normalizeAsync(input.basis)).index;
  let raw = mergeNativeGraphs([input.basis, ...input.accepted]);
  const selected = new Set<string>();
  for (const frame of input.frames) {
    const selectedIds = selectedClaims(originalIndex, frame, candidates, input.writer);
    const support = [];
    for (const candidate of candidates)
      if (selectedIds.has(candidate.row.id)) {
        required.set(candidate.row.id, candidate);
        selected.add(candidate.row.id);
        support.push(candidate.graph);
      }
    // Validate again on only selected support. The validator's hydrated result cannot borrow the catalogue.
    raw = await validateNativeFrameAsync(
      mergeNativeGraphs([raw, ...support]),
      frame,
      new Set([input.writer]),
      resources.signal,
      resources.views,
    );
  }
  return {
    raw,
    originalRequirements: [...required.values()],
    completionRequirements: input.completionRequirements,
    originGuards: input.catalogue
      .filter(({ row }) => selected.has(row.id))
      .map(({ origin, baseline, view }) => ({
        originId: origin.id,
        revision: origin.revision,
        requirementIds: origin.requirementIds,
        baseline: { id: baseline.id, revision: baseline.revision },
        view: { id: view.id, revision: view.revision },
      })),
    resolutionSupport: [...resolutionSupport.values()],
  };
};

/** Ordered settlement recomputes retained frames rather than trusting old completion IDs as raw provenance. */
export const resolveNativeOriginalDependencies = (input: {
  basis: string;
  accepted: readonly string[];
  frames: readonly string[];
  writer: number;
  basisRequirements: readonly (NativeRequirement | undefined)[];
  catalogue: readonly ResolvedNativeOrigin[];
  resources: NativeResources;
}) => {
  const required = new Map<string, ResolvedNativeRequirement>();
  const resolve = (row: NativeRequirement | undefined) => {
    if (!row) throw new NativeProofUnavailable(new Error("Original Native requirement is missing"));
    input.resources.existingBody(row.body);
    return { row, graph: input.resources.existingGraph(row.graph) };
  };
  for (const row of input.basisRequirements) {
    const resolved = resolve(row);
    required.set(resolved.row.id, resolved);
  }
  const candidates = input.catalogue.map((origin) => ({
    row: origin.row,
    graph: origin.graph,
    index: normalizeNativeGraph(origin.graph).index,
    before: normalizeNativeGraph(origin.before).index,
  }));
  const originalIndex = normalizeNativeGraph(input.basis).index;
  const prefixRequirements: string[][] = [];
  const replay = createFrameReplay(new Set([input.writer]));
  let raw = mergeNativeGraphs([input.basis, ...input.accepted]);
  for (const frame of input.frames) {
    const ids = selectedClaims(originalIndex, frame, candidates, input.writer);
    const support = [];
    for (const candidate of candidates)
      if (ids.has(candidate.row.id)) {
        required.set(candidate.row.id, candidate);
        support.push(candidate.graph);
      }
    raw = replay(mergeNativeGraphs([raw, ...support]), frame);
    prefixRequirements.push([...required.keys()]);
  }
  return { raw, originalRequirements: [...required.values()], prefixRequirements };
};
