import { mergeText } from "../core/text";
import { nativeGraphCovers, normalizeNativeGraph } from "./graph";
import type { NativeGraphViews } from "./graph-views";
import type { NativeBasis, NativeLineage, NativeRequirement } from "./metadata-types";

export interface ResolvedNativeRequirement {
  row: NativeRequirement;
  graph: string;
}
export interface NativeClassificationInput {
  basis: NativeBasis;
  basisGraph: string;
  lineage: NativeLineage;
  canonical: string;
  raw: string;
  completed: string;
  originalRequirements: ResolvedNativeRequirement[];
  completionRequirements: ResolvedNativeRequirement[];
  producerGraphs: string[];
  pendingIds: ReadonlySet<string>;
  trustedTransitions: string[];
  represented?: { graph: string; producerIds: ReadonlySet<string> };
}

function* question(kind: "covers" | "same", have: string, required: string) {
  const result: boolean = yield { kind, have, required };
  return result;
}
function* accepted(input: NativeClassificationInput, graph: string) {
  if (yield* question("covers", input.canonical, graph)) return true;
  for (const old of input.trustedTransitions) if (yield* question("covers", old, graph)) return true;
  return false;
}
function* represented(input: NativeClassificationInput, { row, graph }: ResolvedNativeRequirement) {
  if (!input.represented?.producerIds.has(row.producer)) return false;
  return yield* question("covers", input.represented.graph, graph);
}
function* representedBasis(input: NativeClassificationInput) {
  if (!input.originalRequirements.length || !input.represented) return false;
  return yield* question("covers", mergeText([input.canonical, input.represented.graph]).state, input.basisGraph);
}

function* originalDisposition(input: NativeClassificationInput) {
  for (const requirement of input.originalRequirements) {
    if ((yield* accepted(input, requirement.graph)) || (yield* represented(input, requirement))) continue;
    const pending = [requirement.row.producer, ...requirement.row.aliases].some((id) => input.pendingIds.has(id));
    if (pending) return { kind: "held" as const, reason: "original-basis-pending" };
    if (requirement.row.status === "unknown" || requirement.row.status === "pending")
      return { kind: "unknown" as const, reason: "original-basis-unconfirmed" };
    return { kind: "retired" as const, reason: "original-basis-uncovered" };
  }
  return undefined;
}

/** Both drivers use the same G1 decisions; only the owned graph-work scheduling differs. */
function* classification(input: NativeClassificationInput) {
  if (input.lineage.status === "retired") return { kind: "retired" as const, reason: "lineage-retired" };
  const original = yield* originalDisposition(input);
  if (original) return original;
  if (!(yield* accepted(input, input.basisGraph)) && !(yield* representedBasis(input)))
    return { kind: "held" as const, reason: "accepted-transition-required" };
  if (!(yield* question("covers", input.raw, input.basisGraph)))
    return { kind: "unknown" as const, reason: "original-basis-not-preserved" };
  const actual = mergeText([input.canonical, input.raw, ...input.producerGraphs]).state;
  if (!(yield* question("same", actual, input.completed)) || !(yield* question("covers", input.completed, input.raw)))
    return { kind: "unknown" as const, reason: "complete-history-provenance-unresolved" };
  if (input.represented && !(yield* question("covers", input.completed, input.represented.graph)))
    return { kind: "held" as const, reason: "represented-native-footprint-missing" };
  for (const requirement of input.completionRequirements) {
    if (!(yield* accepted(input, requirement.graph)) && !(yield* represented(input, requirement)))
      return { kind: "held" as const, reason: "completion-only-dependency" };
  }
  return { kind: "ready" as const, reason: "actual-completed-history-covered" };
}

/** Actual complete history and deletion identities, never vectors or spelling. */
export const classifyNativeIntent = (input: NativeClassificationInput) => {
  const questions = classification(input);
  let step = questions.next();
  while (!step.done) {
    const { kind, have, required } = step.value;
    const result =
      kind === "covers"
        ? nativeGraphCovers(have, required)
        : normalizeNativeGraph(have).digest === normalizeNativeGraph(required).digest;
    step = questions.next(result);
  }
  return step.value;
};

export const classifyNativeIntentAsync = async (
  input: NativeClassificationInput,
  views: NativeGraphViews,
  signal: AbortSignal,
) => {
  const questions = classification(input);
  let step = questions.next();
  while (!step.done) {
    signal.throwIfAborted();
    const { kind, have, required } = step.value;
    const result =
      kind === "covers"
        ? await views.covers(have, required)
        : (await views.normalizeAsync(have)).digest === (await views.normalizeAsync(required)).digest;
    step = questions.next(result);
  }
  signal.throwIfAborted();
  return step.value;
};
