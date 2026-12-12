import * as Y from "yjs";
import { nativeHash } from "./binding";

export class NativeGraphError extends Error {}
export type NativeClockId = readonly [number, number] | null;
/** Transient normalization only. Literal live units must never be serialized into SQL metadata. */
export interface NativeAtom {
  client: number;
  clock: number;
  origin: NativeClockId;
  right: NativeClockId;
  deleted: boolean;
  unit: number | null;
}
export const nativeIdKey = (client: number, clock: number) => `${client}:${clock}`;
export const nativeId = (id: { client: number; clock: number } | null): NativeClockId =>
  id ? [id.client, id.clock] : null;
export const sameNativeIdentity = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);
export const nativeStateBytes = (state: string) => new Uint8Array(Buffer.from(state, "base64"));
export const encodeNativeState = (document: Y.Doc) => Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");

export const withNativeDocument = <T>(state: string | undefined, work: (document: Y.Doc) => T) => {
  const document = new Y.Doc({ gc: false });
  try {
    document.getText("t");
    if (state) Y.applyUpdate(document, nativeStateBytes(state));
    return work(document);
  } finally {
    document.destroy();
  }
};
const validId = (id: Exclude<NativeClockId, null>) =>
  Number.isSafeInteger(id[0]) && id[0] >= 0 && Number.isSafeInteger(id[1]) && id[1] >= 0;
function* itemAtoms(item: Y.Item) {
  const content = item.content;
  if (!(content instanceof Y.ContentString) && !(content instanceof Y.ContentDeleted))
    throw new NativeGraphError("Native text has unsupported content");
  if (!item.deleted && !(content instanceof Y.ContentString))
    throw new NativeGraphError("Native live text content is unavailable");
  for (let offset = 0; offset < item.length; offset++) {
    const current = [item.id.client, item.id.clock + offset] as const;
    const origin = offset ? ([item.id.client, item.id.clock + offset - 1] as const) : nativeId(item.origin);
    const right = nativeId(item.rightOrigin);
    if (!validId(current) || (origin && !validId(origin)) || (right && !validId(right)))
      throw new NativeGraphError("Invalid native causal identity");
    const atom: NativeAtom = {
      client: current[0],
      clock: current[1],
      origin,
      right,
      deleted: item.deleted,
      unit: item.deleted || !(content instanceof Y.ContentString) ? null : content.str.charCodeAt(offset),
    };
    yield atom;
  }
}
const ranges = (atoms: NativeAtom[], deletedOnly: boolean) => {
  const result: [number, number, number][] = [];
  for (const atom of atoms) {
    if (deletedOnly && !atom.deleted) continue;
    const last = result.at(-1);
    if (last && last[0] === atom.client && last[1] + last[2] === atom.clock) last[2]++;
    else result.push([atom.client, atom.clock, 1]);
  }
  return result;
};

const graphAtoms = (document: Y.Doc) => {
  if ([...document.share.keys()].some((name) => name !== "t")) throw new NativeGraphError("Unrelated native root");
  if (document.store.pendingStructs || document.store.pendingDs) throw new NativeGraphError("Incomplete native graph");
  const root = document.getText("t");
  const atoms: NativeAtom[] = [];
  for (const structs of document.store.clients.values())
    for (const item of structs) {
      if (!(item instanceof Y.Item) || item.parent !== root || item.parentSub !== null)
        throw new NativeGraphError("Native graph is not plain text or has erased parent identity");
      for (const atom of itemAtoms(item)) atoms.push(atom);
    }
  atoms.sort((left, right) => left.client - right.client || left.clock - right.clock);
  return atoms;
};
const assertOrigins = (atoms: NativeAtom[]) => {
  const known = new Set(atoms.map((atom) => nativeIdKey(atom.client, atom.clock)));
  for (const atom of atoms)
    for (const ref of [atom.origin, atom.right])
      if (ref && !known.has(nativeIdKey(ref[0], ref[1]))) throw new NativeGraphError("Missing native causal origin");
};

/** Restricted closed plain-t graph relation; ordinary generic Records text semantics are unchanged. */
export const normalizeNativeGraph = (state: string) =>
  withNativeDocument(state, (document) => {
    const atoms = graphAtoms(document);
    assertOrigins(atoms);
    return {
      atoms,
      digest: nativeHash(JSON.stringify(atoms)),
      insertions: ranges(atoms, false),
      deletions: ranges(atoms, true),
    };
  });

export const nativeGraphCovers = (have: string, required: string) => {
  const h = normalizeNativeGraph(have);
  const r = normalizeNativeGraph(required);
  const byId = new Map(h.atoms.map((atom) => [nativeIdKey(atom.client, atom.clock), atom]));
  for (const atom of r.atoms) {
    const found = byId.get(nativeIdKey(atom.client, atom.clock));
    if (
      !found ||
      !sameNativeIdentity(found.origin, atom.origin) ||
      !sameNativeIdentity(found.right, atom.right) ||
      (atom.deleted && !found.deleted)
    )
      return false;
  }
  // Required-first replay preserves Yjs's ordinary UTF16 split behavior and rejects replaced live identity.
  const replay = withNativeDocument(required, (document) => {
    Y.applyUpdate(document, nativeStateBytes(have));
    return encodeNativeState(document);
  });
  return normalizeNativeGraph(replay).digest === h.digest;
};
