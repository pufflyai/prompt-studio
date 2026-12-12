import * as Y from "yjs";
import {
  encodeNativeState,
  type NativeAtom,
  NativeGraphError,
  nativeGraphCovers,
  nativeId,
  nativeIdKey,
  nativeStateBytes,
  normalizeNativeGraph,
  sameNativeIdentity,
  withNativeDocument,
} from "./graph";

const claims = (raw: Y.Item, cuts: number[]) => {
  if (!(raw.content instanceof Y.ContentString)) return undefined;
  let tail = new Y.ContentString(raw.content.str);
  let previous = raw.id.clock;
  const parts: string[] = [];
  // Official splice at actual integrated Item boundaries handles ordinary half-surrogate editing.
  for (const cut of cuts)
    if (cut > raw.id.clock && cut < raw.id.clock + raw.length) {
      const right = tail.splice(cut - previous);
      parts.push(tail.str);
      tail = right;
      previous = cut;
    }
  return parts.join("") + tail.str;
};
const assertItem = (raw: Y.Item) => {
  // Encoded root names are not represented by Item's integrated-parent declaration.
  const parent: unknown = raw.parent;
  if (raw.parentSub !== null || (parent !== null && parent !== "t"))
    throw new NativeGraphError("Native frame has an unsupported parent");
  if (!(raw.content instanceof Y.ContentString) && !(raw.content instanceof Y.ContentDeleted))
    throw new NativeGraphError("Native frame has unsupported content");
};

interface FrameClaims {
  known: Set<string>;
  result: Map<string, NativeAtom>;
  cuts: Map<number, number[]>;
  declaredWriters: ReadonlySet<number>;
}
const assertClaims = (raw: Y.Item, context: FrameClaims) => {
  assertItem(raw);
  const live = claims(raw, context.cuts.get(raw.id.client) ?? []);
  for (let offset = 0; offset < raw.length; offset++) {
    const id = nativeIdKey(raw.id.client, raw.id.clock + offset);
    const found = context.result.get(id);
    const origin = offset ? [raw.id.client, raw.id.clock + offset - 1] : nativeId(raw.origin);
    if (
      !found ||
      !sameNativeIdentity(origin, found.origin) ||
      !sameNativeIdentity(nativeId(raw.rightOrigin), found.right)
    )
      throw new NativeGraphError("Native frame causal identity differs");
    if (!context.known.has(id) && !context.declaredWriters.has(raw.id.client))
      throw new NativeGraphError("Undeclared native writer");
    if (raw.content instanceof Y.ContentDeleted) {
      if (!found.deleted) throw new NativeGraphError("Native frame erased live content");
    } else if (!found.deleted && live!.charCodeAt(offset) !== found.unit)
      throw new NativeGraphError("Native frame live content differs");
  }
};
const assertDeletions = (decoded: ReturnType<typeof Y.decodeUpdate>, result: Map<string, NativeAtom>) => {
  for (const [client, ranges] of decoded.ds.clients)
    for (const range of ranges)
      for (let offset = 0; offset < range.len; offset++)
        if (!result.get(nativeIdKey(client, range.clock + offset))?.deleted)
          throw new NativeGraphError("Unresolved native deletion");
};
const assertOmittedBasis = (skip: Y.Skip, context: FrameClaims) => {
  const end = skip.id.clock + skip.length;
  if (!Number.isSafeInteger(skip.id.clock) || !Number.isSafeInteger(end) || skip.id.clock < 0 || skip.length <= 0)
    throw new NativeGraphError("Invalid omitted native basis range");
  for (let clock = skip.id.clock; clock < end; clock++) {
    const id = nativeIdKey(skip.id.client, clock);
    if (!context.known.has(id) || !context.result.has(id))
      throw new NativeGraphError("Omitted native frame range is not supplied by its basis");
  }
};

/** Writer declarations must already be authenticated by the private context/preparation owner. */
export const validateNativeFrame = (basis: string, update: string, declaredWriters: ReadonlySet<number>) => {
  const before = normalizeNativeGraph(basis);
  const completed = withNativeDocument(basis, (document) => {
    Y.applyUpdate(document, nativeStateBytes(update));
    return encodeNativeState(document);
  });
  const after = normalizeNativeGraph(completed);
  const cuts = withNativeDocument(completed, (document) => {
    const result = new Map<number, number[]>();
    for (const [client, structs] of document.store.clients)
      result.set(
        client,
        [...new Set(structs.flatMap((item) => [item.id.clock, item.id.clock + item.length]))].sort((a, b) => a - b),
      );
    return result;
  });
  const known = new Set(before.atoms.map((atom) => nativeIdKey(atom.client, atom.clock)));
  const result = new Map(after.atoms.map((atom) => [nativeIdKey(atom.client, atom.clock), atom]));
  const decoded = Y.decodeUpdate(nativeStateBytes(update));
  for (const raw of decoded.structs) {
    if (raw instanceof Y.Skip) {
      assertOmittedBasis(raw, { known, result, cuts, declaredWriters });
      continue;
    }
    if (!(raw instanceof Y.Item)) throw new NativeGraphError("Native frame has erased parent identity");
    assertClaims(raw, { known, result, cuts, declaredWriters });
  }
  assertDeletions(decoded, result);
  if (!nativeGraphCovers(completed, basis)) throw new NativeGraphError("Native frame lost its basis");
  return completed;
};
