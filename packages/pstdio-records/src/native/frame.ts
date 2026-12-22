import * as Y from "yjs";
import {
  encodeNativeState,
  NativeGraphError,
  nativeGraphCovers,
  nativeId,
  nativeStateBytes,
  normalizeNativeGraph,
  sameNativeIdentity,
  withNativeDocument,
} from "./graph";
import { NativeGraphViews } from "./graph-views";
import { nativeGraphLiveStride, nativeGraphStructStride, yieldNativeGraph } from "./graph-yield";
import type { NativeSpanIndex } from "./span-index";
import { type NativeSpan, nativeRangeEnd, nativeSpanOrigin } from "./span-types";

function* claims(raw: Y.Item, cuts: number[]) {
  if (!(raw.content instanceof Y.ContentString)) return undefined;
  let tail = new Y.ContentString(raw.content.str);
  let previous = raw.id.clock;
  const parts: string[] = [];
  // Digest coalescing must not hide these actual integrated Item boundaries.
  for (const cut of cuts) {
    const right = tail.splice(cut - previous);
    parts.push(tail.str);
    tail = right;
    previous = cut;
    yield;
  }
  parts.push(tail.str);
  return parts.join("");
}
const assertItem = (raw: Y.Item, root: string) => {
  const parent: unknown = raw.parent;
  if (raw.parentSub !== null || (parent !== null && parent !== root))
    throw new NativeGraphError("Native frame has an unsupported parent");
  if (!(raw.content instanceof Y.ContentString) && !(raw.content instanceof Y.ContentDeleted))
    throw new NativeGraphError("Native frame has unsupported content");
};

interface FrameClaims {
  root: string;
  before: NativeSpanIndex;
  result: NativeSpanIndex;
  declaredWriters: ReadonlySet<number>;
}
function* coveredRange(index: NativeSpanIndex, client: number, start: number, end: number, deleted = false) {
  const range = index.range(client, start, end);
  for (let step = range.next(); ; step = range.next()) {
    if (step.done) return step.value;
    if (deleted && !step.value.span.deleted) return false;
    yield;
  }
}

function* assertContent(
  raw: Y.Item,
  context: FrameClaims,
  found: NativeSpan,
  start: number,
  stop: number,
  live: string | undefined,
) {
  if (raw.content instanceof Y.ContentDeleted) {
    if (!found.deleted) throw new NativeGraphError("Native frame erased live content");
    return;
  }
  if (found.deleted) return;
  for (let left = start; left < stop; left += nativeGraphLiveStride) {
    const right = Math.min(stop, left + nativeGraphLiveStride);
    if (!context.result.liveMatches(found, left, right, live!, left - raw.id.clock))
      throw new NativeGraphError("Native frame live content differs");
    yield;
  }
}

function* assertClaims(raw: Y.Item, context: FrameClaims) {
  assertItem(raw, context.root);
  const end = nativeRangeEnd(raw.id.client, raw.id.clock, raw.length);
  const live = yield* claims(raw, context.result.itemCuts(raw.id.client, raw.id.clock, end));
  const range = context.result.range(raw.id.client, raw.id.clock, end);
  for (let step = range.next(); ; step = range.next()) {
    if (step.done) {
      if (!step.value) throw new NativeGraphError("Native frame causal identity differs");
      break;
    }
    const { span: found, start, end: stop } = step.value;
    const origin = start === raw.id.clock ? nativeId(raw.origin) : ([raw.id.client, start - 1] as const);
    if (
      !sameNativeIdentity(origin, nativeSpanOrigin(found, start)) ||
      !sameNativeIdentity(nativeId(raw.rightOrigin), found.right)
    )
      throw new NativeGraphError("Native frame causal identity differs");
    yield* assertContent(raw, context, found, start, stop, live);
    yield;
  }
  if (
    !(yield* coveredRange(context.before, raw.id.client, raw.id.clock, end)) &&
    !context.declaredWriters.has(raw.id.client)
  )
    throw new NativeGraphError("Undeclared native writer");
}
function* assertDeletions(decoded: ReturnType<typeof Y.decodeUpdate>, result: NativeSpanIndex) {
  for (const [client, ranges] of decoded.ds.clients)
    for (const range of ranges) {
      const end = nativeRangeEnd(client, range.clock, range.len);
      if (!(yield* coveredRange(result, client, range.clock, end, true)))
        throw new NativeGraphError("Unresolved native deletion");
      yield;
    }
}
function* assertOmittedBasis(skip: Y.Skip, context: FrameClaims) {
  const end = nativeRangeEnd(skip.id.client, skip.id.clock, skip.length);
  if (
    !(yield* coveredRange(context.before, skip.id.client, skip.id.clock, end)) ||
    !(yield* coveredRange(context.result, skip.id.client, skip.id.clock, end))
  )
    throw new NativeGraphError("Omitted native frame range is not supplied by its basis");
}

function* frameChecks(update: string, context: FrameClaims) {
  const decoded = Y.decodeUpdate(nativeStateBytes(update));
  for (const raw of decoded.structs) {
    if (raw instanceof Y.Skip) yield* assertOmittedBasis(raw, context);
    else {
      if (!(raw instanceof Y.Item)) throw new NativeGraphError("Native frame has erased parent identity");
      yield* assertClaims(raw, context);
    }
    yield;
  }
  yield* assertDeletions(decoded, context.result);
}

const frameContext = (
  before: ReturnType<typeof normalizeNativeGraph>,
  after: ReturnType<typeof normalizeNativeGraph>,
  declaredWriters: ReadonlySet<number>,
) => {
  if (before.root !== after.root || before.metadata !== after.metadata)
    throw new NativeGraphError("Native frame changed its source history");
  return { before: before.index, result: after.index, root: before.root, declaredWriters };
};
const completeFrame = (basis: string, update: string) =>
  withNativeDocument(basis, (document) => {
    Y.applyUpdate(document, nativeStateBytes(update));
    return encodeNativeState(document);
  });

/** Writer declarations must already be authenticated by the private context/preparation owner. */
export const createFrameReplay = (declaredWriters: ReadonlySet<number>) => {
  // Ordered settlement often replays many retained updates already in the accepted graph.
  // Reuse only one byte-identical before/after pair. Every raw claim is still checked.
  let previous: { state: string; context: FrameClaims } | undefined;
  return (basis: string, update: string) => {
    const completed = completeFrame(basis, update);
    const same = basis === completed;
    const cached = same && previous?.state === basis ? previous.context : undefined;
    const context =
      cached ?? frameContext(normalizeNativeGraph(basis), normalizeNativeGraph(completed), declaredWriters);
    for (const _ of frameChecks(update, context)) {
    }
    if (!cached && !nativeGraphCovers(completed, basis)) throw new NativeGraphError("Native frame lost its basis");
    previous = same ? { state: basis, context } : undefined;
    return completed;
  };
};

export const validateNativeFrame = (basis: string, update: string, declaredWriters: ReadonlySet<number>) =>
  createFrameReplay(declaredWriters)(basis, update);

export const validateNativeFrameAsync = async (
  basis: string,
  update: string,
  declaredWriters: ReadonlySet<number>,
  signal: AbortSignal,
  views = new NativeGraphViews(signal),
) => {
  signal.throwIfAborted();
  const before = await views.normalizeAsync(basis);
  const completed = completeFrame(basis, update);
  const after = await views.normalizeAsync(completed);
  let count = 0;
  for (const _ of frameChecks(update, frameContext(before, after, declaredWriters))) {
    signal.throwIfAborted();
    if (++count % nativeGraphStructStride === 0) await yieldNativeGraph(signal);
  }
  if (!(await views.covers(completed, basis))) throw new NativeGraphError("Native frame lost its basis");
  return completed;
};
