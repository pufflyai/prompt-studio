import { isUnder, valueAt } from "../core/paths";
import { mergeText } from "../core/text";
import type { Change, Save } from "../core/types";
import { canonicalOf, textStateOf } from "../engine/state";
import type { StoreReadView } from "../store/store";
import type { PendingEntry } from "../store/types";
import { type NativeFieldBinding, nativeBindingKey, nativeHash } from "./binding";
import { nativeFieldAddress, nativeRows } from "./metadata";
import { nativeOrigins } from "./origins";
import { nativeSaveIdentity } from "./save-identity";
import { nativeTerminalRecord } from "./terminal";

export class NativeSourceUnavailable extends Error {}

const plainOverlap = (change: Change, path: string) =>
  [...Object.keys(change.set ?? {}), ...(change.unset ?? [])].some(
    (plain) => plain === path || isUnder(plain, path) || isUnder(path, plain),
  );

const sourceReadiness = (
  read: StoreReadView,
  binding: NativeFieldBinding,
  pending: PendingEntry[],
  visible: string,
) => {
  const record = read.get(binding.itemId);
  const canonical = canonicalOf(record);
  if (nativeTerminalRecord(read, binding) || canonical?.deleted)
    return { kind: "retired" as const, reason: "source-terminal" };
  if (!read.schema[binding.kind]?.text?.includes(binding.path) || (record && record.kind !== binding.kind))
    return { kind: "held" as const, reason: "source-declaration-unavailable" };
  const ownChanges = pending.flatMap((entry) =>
    entry.save.changes.filter((change) => change.id === binding.itemId && change.kind === binding.kind),
  );
  if (ownChanges.some((change) => plainOverlap(change, binding.path)))
    return { kind: "held" as const, reason: "source-visible-plain-overlap" };
  if (record?.vdeleted || !record || valueAt(record.val, binding.path) !== mergeText([visible]).text)
    return { kind: "held" as const, reason: "source-visible-representation-unavailable" };
  const canonicalText = canonical?.texts?.[binding.path];
  if (canonicalText === undefined) {
    if (ownChanges.some((change) => change.text?.[binding.path] !== undefined))
      return { kind: "provisional" as const, reason: "source-initialization-pending" };
    return { kind: "held" as const, reason: "source-uninitialized" };
  }
  if (valueAt(canonical!.val, binding.path) !== mergeText([canonicalText]).text)
    return { kind: "held" as const, reason: "source-canonical-representation-unavailable" };
  return { kind: "ready" as const, reason: "source-canonical-and-visible-ready" };
};

export const assertNativeExposure = (snapshot: ReturnType<typeof snapshotNativeField>) => {
  if (snapshot.readiness.kind !== "ready" && snapshot.readiness.kind !== "provisional")
    throw new NativeSourceUnavailable(snapshot.readiness.reason);
};

export const pendingFieldGraph = (save: Save, binding: NativeFieldBinding) => {
  const updates = save.changes.flatMap((change) =>
    change.id === binding.itemId && change.kind === binding.kind && change.text?.[binding.path]
      ? [change.text[binding.path]]
      : [],
  );
  return updates.length ? mergeText(updates).state : undefined;
};

export const snapshotNativeField = (read: StoreReadView, binding: NativeFieldBinding, changes: Change[] = []) => {
  nativeBindingKey(binding);
  const record = read.get(binding.itemId);
  const pending = read.pending();
  const own = pending.filter((entry) => entry.save.changes.some((change) => change.id === binding.itemId));
  const canonical = canonicalOf(record)?.texts?.[binding.path] ?? mergeText([]).state;
  const visible =
    textStateOf(
      record,
      own.map((entry) => entry.save),
      binding.itemId,
      binding.path,
    ) ?? canonical;
  const producers = own.flatMap((entry) => {
    const graph = pendingFieldGraph(entry.save, binding);
    return graph ? [{ ...entry, graph }] : [];
  });
  return {
    canonical,
    visible,
    producers,
    pending,
    readiness: sourceReadiness(read, binding, own, visible),
    epoch: read.meta().epoch,
    position: { epoch: read.meta().epoch, appliedSeq: read.meta().appliedSeq, appliedPos: read.meta().appliedPos },
    token: nativeReadToken(read, binding, pending, changes),
  };
};

export const nativeReadToken = (
  read: StoreReadView,
  binding: NativeFieldBinding,
  pending: PendingEntry[],
  changes: Change[] = [],
) => {
  const ids = new Set([binding.itemId, ...changes.map((change) => change.id)]);
  const relevant = pending.filter((entry) => entry.save.changes.some((change) => ids.has(change.id)));
  const address = nativeFieldAddress(binding);
  const rows = [
    ...nativeRows(read, "native-source", binding.itemId),
    ...nativeRows(read, "native-lineage", address),
    ...[...nativeRows(read, "native-lineage", address)].flatMap((lineage) =>
      nativeOrigins(read, binding.itemId, lineage.id),
    ),
    ...nativeRows(read, "native-basis", address),
    ...nativeRows(read, "native-requirement", binding.itemId),
    ...nativeRows(read, "native-transition", address),
    ...[nativeTerminalRecord(read, binding)].filter((row) => row !== undefined),
    ...relevant.flatMap((entry) => [...nativeRows(read, "native-carrier", entry.save.id)]),
  ];
  return nativeHash(
    JSON.stringify({
      epoch: read.meta().epoch,
      records: [...read.getMany([...ids].map((id) => ({ id })))],
      schema: [...new Set([binding.kind, ...changes.map((change) => change.kind)])].map((kind) => [
        kind,
        read.schema[kind],
      ]),
      pending: relevant.map((entry) => ({
        id: entry.save.id,
        hash: nativeSaveIdentity(entry.save).saveHash,
        batch: entry.batch,
      })),
      rows: rows
        .map((row) => [row.type, row.id, row.revision])
        .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
    }),
  );
};
