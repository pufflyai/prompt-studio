import * as Y from "yjs";
import { nativeHash } from "./binding";
import { nativeGraphStructStride, yieldNativeGraph } from "./graph-yield";
import { nativeTextHistory } from "./released-text";
import { nativeSpanDigest, nativeSpanDigestAsync, nativeSpanRanges } from "./span-digest";
import { NativeSpanIndex } from "./span-index";
import {
  assertNativeId,
  type NativeClockId,
  NativeGraphError,
  type NativeSpan,
  nativeId,
  nativeNormalization,
  nativeRangeEnd,
  sameNativeIdentity,
} from "./span-types";

interface MutableSpan {
  client: number;
  start: number;
  end: number;
  origin: NativeClockId;
  right: NativeClockId;
  deleted: boolean;
  units: string[] | null;
}

const itemSpan = (item: Y.Item): MutableSpan => {
  const content = item.content;
  if (!(content instanceof Y.ContentString) && !(content instanceof Y.ContentDeleted))
    throw new NativeGraphError("Native text has unsupported content");
  if (!item.deleted && !(content instanceof Y.ContentString))
    throw new NativeGraphError("Native live text content is unavailable");
  const end = nativeRangeEnd(item.id.client, item.id.clock, item.length);
  if (content.getLength() !== item.length) throw new NativeGraphError("Native content range differs");
  const origin = nativeId(item.origin);
  const right = nativeId(item.rightOrigin);
  assertNativeId(origin);
  assertNativeId(right);
  return {
    client: item.id.client,
    start: item.id.clock,
    end,
    origin,
    right,
    deleted: item.deleted,
    units: !item.deleted && content instanceof Y.ContentString ? [content.str] : null,
  };
};

const coalesce = (input: MutableSpan[]) => {
  const spans: MutableSpan[] = [];
  for (const span of input) {
    const previous = spans.at(-1);
    if (
      previous &&
      previous.client === span.client &&
      previous.end === span.start &&
      previous.deleted === span.deleted &&
      sameNativeIdentity(previous.right, span.right) &&
      sameNativeIdentity(span.origin, [span.client, span.start - 1])
    ) {
      previous.end = span.end;
      if (previous.units && span.units) previous.units.push(...span.units);
    } else spans.push(span);
  }
  return Object.freeze(
    spans.map((span): NativeSpan => Object.freeze({ ...span, units: span.units ? Object.freeze(span.units) : null })),
  );
};

const assertOrigins = (index: NativeSpanIndex) => {
  for (const span of index.spans)
    for (const ref of [span.origin, span.right])
      if (ref && !index.find(ref[0], ref[1])) throw new NativeGraphError("Missing native causal origin");
};

function* nativeItems(document: Y.Doc, history: ReturnType<typeof nativeTextHistory>) {
  if (document.store.pendingStructs || document.store.pendingDs) throw new NativeGraphError("Incomplete native graph");
  const root = document.getText(history.root);
  for (const [client, structs] of document.store.clients) {
    let end = -1;
    for (const item of structs) {
      if (item instanceof Y.Item && item.parent !== root && history.append) {
        history.append(item);
        yield undefined;
        continue;
      }
      if (!(item instanceof Y.Item) || item.parent !== root || item.parentSub !== null)
        throw new NativeGraphError("Native graph is not plain text or has erased parent identity");
      const span = itemSpan(item);
      if (span.client !== client || span.start < end) throw new NativeGraphError("Invalid native struct ordering");
      end = span.end;
      yield span;
    }
  }
}

const collection = () => ({ input: [] as MutableSpan[], cuts: new Map<number, Set<number>>() });
const append = (state: ReturnType<typeof collection>, span: MutableSpan) => {
  let boundaries = state.cuts.get(span.client);
  if (!boundaries) {
    boundaries = new Set();
    state.cuts.set(span.client, boundaries);
  }
  boundaries.add(span.start);
  boundaries.add(span.end);
  state.input.push(span);
};
const finish = ({ input, cuts }: ReturnType<typeof collection>) => {
  input.sort((left, right) => left.client - right.client || left.start - right.start);
  const spans = coalesce(input);
  const index = new NativeSpanIndex(
    spans,
    new Map([...cuts].map(([client, values]) => [client, Object.freeze([...values].sort((a, b) => a - b))])),
  );
  assertOrigins(index);
  return { spans, index };
};
const facts = (
  { spans, index }: ReturnType<typeof finish>,
  digest: string,
  history: ReturnType<typeof nativeTextHistory>,
) => {
  const metadata = history.entries && nativeHash(JSON.stringify(history.entries.sort()));
  return {
    normalization: nativeNormalization,
    index,
    root: history.root,
    seed: history.seed,
    metadata,
    digest: metadata ? nativeHash(JSON.stringify([history.root, metadata, digest])) : digest,
    insertions: nativeSpanRanges(spans, false),
    deletions: nativeSpanRanges(spans, true),
  };
};

/** Both drivers consume the same validated Item stream and canonical structural rules. */
export const nativeDocumentSpans = (document: Y.Doc) => {
  const state = collection();
  const history = nativeTextHistory(document);
  for (const span of nativeItems(document, history)) if (span) append(state, span);
  const graph = finish(state);
  return facts(graph, nativeSpanDigest(graph.spans), history);
};

export const nativeDocumentSpansAsync = async (document: Y.Doc, signal: AbortSignal) => {
  const state = collection();
  const history = nativeTextHistory(document);
  let count = 0;
  for (const span of nativeItems(document, history)) {
    signal.throwIfAborted();
    if (span) append(state, span);
    if (++count % nativeGraphStructStride === 0) await yieldNativeGraph(signal);
  }
  await yieldNativeGraph(signal);
  const graph = finish(state);
  await yieldNativeGraph(signal);
  return facts(graph, await nativeSpanDigestAsync(graph.spans, signal), history);
};
