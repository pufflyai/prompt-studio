import { fold } from "../core/fold";
import type { Save } from "../core/types";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { readNative } from "./metadata";
import type { NativeCarrier } from "./metadata-types";
import { nativeSaveIdentity } from "./save-identity";

/** Generic folding cannot erase native phase/certificate barriers in any authority namespace. */
export const foldGenericRuns = (read: StoreReadView, pending: PendingEntry[], device: string, nextId: () => string) => {
  const result: PendingEntry[] = [];
  let generic: Save[] = [];
  const flush = () => {
    result.push(...fold(generic, device, nextId).map((save) => ({ save, batch: null })));
    generic = [];
  };
  for (const entry of pending) {
    if (entry.batch !== null || readNative(read, "native-carrier", entry.save.id, entry.save.id)) {
      flush();
      result.push(entry);
    } else generic.push(entry.save);
  }
  flush();
  return result;
};

const textOnly = (save: Save) => {
  if (save.conditional || save.changes.length !== 1) return false;
  const change = save.changes[0];
  return (
    !change.del && !change.set && !change.unset?.length && !change.pbase && Object.keys(change.text ?? {}).length === 1
  );
};

/** This is only a candidate. Its represented graphs/body must be prepared and certified before replacement. */
export const nativeCoalescingCandidate = (read: StoreReadView, pending: PendingEntry[], incoming: Save) => {
  if (!textOnly(incoming)) return undefined;
  const previous = pending.at(-1);
  if (!previous || previous.batch !== null || !textOnly(previous.save) || previous.save.actor !== incoming.actor)
    return undefined;
  const carrier = readNative(read, "native-carrier", previous.save.id, previous.save.id);
  if (!carrier || carrier.everAssigned || carrier.phase !== "ready") return undefined;
  const a = previous.save.changes[0];
  const b = incoming.changes[0];
  if (a.id !== b.id || a.kind !== b.kind || Object.keys(a.text!)[0] !== Object.keys(b.text!)[0]) return undefined;
  if (nativeSaveIdentity(previous.save).saveHash !== carrier.body.saveHash)
    throw new Error("Native coalescing source body differs from its certificate");
  const save: Save = {
    ...incoming,
    supersedes: [...new Set([previous.save.id, ...(previous.save.supersedes ?? []), ...(incoming.supersedes ?? [])])],
  };
  return { previous, carrier, save };
};

export const nativeComponentsOf = (carrier: NativeCarrier) =>
  carrier.components.map((component) => structuredClone(component));
