import { collectionItem, collectionMarker, keyPrefixes, live, writtenByMove } from "./ordered-move-catchup";

export { planCatchUpMoves, prepareCatchUpMoves } from "./ordered-move-catchup";

import type { Json } from "pstdio-sync-contracts";
import { storageRecordId } from "./namespaces";
import type { OrderedBase } from "./ordered-base";
import { conditionForward, forwardIdentity, matchesForward, parts } from "./ordered-forward-base";
import { isOrderedMoveOperation } from "./ordered-move";
import type { StrandedOrigin } from "./ordered-move-lineage";
import { movedBaseStamps, type ReadReceipt } from "./ordered-move-stamps";
import {
  type OrderedEdit,
  type OrderedOperation,
  type OrderedRecord,
  prepareOrderedOperation,
} from "./ordered-operation";
import { orderedBody } from "./ordered-projection";

type Reader = (ids: string[]) => Promise<ReadonlyMap<string, OrderedRecord>>;
type Prepared = { operation: OrderedOperation; identity: string };

/**
 * Old collection items that a move deleted, with the record each moved to. The base describes the
 * record as the move left it, so a forwarded write loses to any edit saved there after the move.
 */
type SourceHistory = { receipt: ReadReceipt; requestIdentity: (id: string) => Promise<string | undefined> };
const sameTarget = async (
  edit: OrderedOperation["edits"][number],
  old: OrderedRecord,
  target: OrderedRecord,
  history: SourceHistory,
) =>
  old.lifetime === target.stamps[""] ||
  (await matchesForward(edit.base?.lifetime ?? edit.condition?.lifetime, target.lifetime, history.requestIdentity));
const displacedTargets = async (operation: OrderedOperation, canonical: Reader, history: SourceHistory) => {
  const items = operation.edits.flatMap((edit) => {
    const item = collectionItem(edit.recordId);
    return item ? [{ recordId: edit.recordId, ...item }] : [];
  });
  const targets = new Map<string, { to: string; base: OrderedBase }>();
  if (!items.length) return targets;
  const prefixFor = await keyPrefixes(canonical, items);
  const moved = new Map<string, string>();
  for (const item of items) {
    const prefix = prefixFor(item.scopeType, item.scopeId, item.name);
    if (prefix !== undefined)
      moved.set(item.recordId, storageRecordId([item.scopeType, item.scopeId, "kv"], prefix + item.itemId));
  }
  const records = await canonical([...moved.keys(), ...moved.values()]);
  for (const [from, to] of moved) {
    const old = records.get(from);
    const target = records.get(to);
    if (!old?.deleted || !writtenByMove(old.lifetime) || !target) continue;
    const base = { version: 1, exists: true, deleted: false, lifetime: target.lifetime, stamps: { "": old.lifetime } };
    const edit = operation.edits.find((item) => item.recordId === from)!;
    if (!(await sameTarget(edit, old, target, history))) continue;
    const stamps = edit.base?.stamps ?? (edit.condition && "stamps" in edit.condition ? edit.condition.stamps : {});
    targets.set(from, {
      to,
      base: { ...base, stamps: await movedBaseStamps(stamps, old, target, history.receipt) } as OrderedBase,
    });
  }
  return targets;
};

/** Old-format body changes unwrapped from the `{ value, sortOrder }` envelope; other channels are dropped. */
const unwrappedChanges = (changes: OrderedOperation["edits"][number]["changes"]) =>
  changes.flatMap((change) => {
    const [body, field, ...rest] = change.path;
    if (body !== "value") return [];
    if (field === undefined) {
      if (!("set" in change)) return [];
      const set = change.set as { value?: Json } | null;
      return [{ path: ["value"], set: set && typeof set === "object" ? (set.value ?? null) : null }];
    }
    return field === "value" ? [{ ...change, path: ["value", ...rest] }] : [];
  });

/** The collection item a record was moved from, found through the live markers of its scope. */
const movedFromItem = (recordId: string, markers: OrderedRecord[]) => {
  const target = parts(recordId);
  if (target?.length !== 4 || target[2] !== "kv") return undefined;
  for (const marker of markers) {
    const found = collectionMarker(marker.recordId);
    if (!found || !live(marker) || found.scopeType !== target[0] || found.scopeId !== target[1]) continue;
    const prefix = (orderedBody(marker).value as { keyPrefix?: unknown } | null)?.keyPrefix;
    if (typeof prefix === "string" && target[3]!.startsWith(prefix))
      return storageRecordId(
        [found.scopeType, found.scopeId, "collection", found.name],
        target[3]!.slice(prefix.length),
      );
  }
  return undefined;
};

/** Record body changes wrapped back into the `{ value, sortOrder }` envelope of a collection item. */
const wrappedChanges = (changes: OrderedOperation["edits"][number]["changes"]) =>
  changes.flatMap((change) => {
    const [body, ...rest] = change.path;
    if (body === undefined) {
      if (!("set" in change)) return [];
      const set = change.set as { value?: Json } | null;
      return [{ path: ["value", "value"], set: set && typeof set === "object" ? (set.value ?? null) : null }];
    }
    return body === "value" ? [{ ...change, path: ["value", "value", ...rest] }] : [];
  });

const movedTexts = (edit: OrderedOperation["edits"][number], prefix: string[]) =>
  (edit.texts ?? []).flatMap((text) =>
    text.path[0] === "value" ? [{ ...text, path: [...prefix, ...text.path.slice(1)], dependencies: [] }] : [],
  );

/**
 * Own edits to a record this device's own move created, when relay order refused that move and
 * another move of the same item won. While the old item is live, the edit goes to it so the winning
 * catch-up move carries it; once the item has moved, it goes to the record with its post-move base.
 */
// One stranded edit: to its live old item, or to the moved record once the old item is gone.
const strandedEdit = async (
  edit: OrderedOperation["edits"][number],
  from: string,
  old: OrderedRecord | undefined,
  record: OrderedRecord | undefined,
  history: SourceHistory,
  origin?: StrandedOrigin,
): Promise<OrderedEdit | undefined> => {
  const deleted = edit.deleted === undefined ? {} : { deleted: edit.deleted };
  if (old && !old.deleted) {
    const texts = movedTexts(edit, ["value", "value"]);
    // Based on the item as it is now: a catch-up that lands first leaves it a move tombstone, so
    // this save is skipped and then forwarded to the moved record; newer edits there keep winning.
    const base = {
      version: 1,
      exists: true,
      deleted: false,
      lifetime: origin?.observed.lifetime ?? old.lifetime,
      stamps: origin?.observed.stamps ?? old.stamps,
    };
    return {
      recordId: from,
      changes: wrappedChanges(edit.changes),
      ...(texts.length ? { texts } : {}),
      ...deleted,
      base: base as OrderedBase,
    };
  }
  if (!old?.deleted || !writtenByMove(old.lifetime) || !record) return undefined;
  if (!(await sameTarget(edit, old, record, history))) return;
  const texts = movedTexts(edit, ["value"]);
  const base = {
    version: 1,
    exists: true,
    deleted: false,
    lifetime: record.lifetime,
    stamps: await movedBaseStamps(origin?.observed.stamps ?? {}, old, record, history.receipt),
  };
  return {
    recordId: record.recordId,
    changes: edit.changes,
    ...(texts.length ? { texts } : {}),
    ...deleted,
    base: base as OrderedBase,
  };
};

// The moves an edit relied on: the one that created the record it saw, and ones its text follows.
const reliedOnMoves = (edit: OrderedOperation["edits"][number]) => {
  const root = parts(edit.base?.stamps[""] ?? "");
  const lifetime = parts(edit.condition?.lifetime ?? edit.base?.lifetime ?? "");
  const created = root?.[0] === "pending" && root[1] ? [root[1]] : [];
  const texts = (edit.texts ?? []).flatMap((text) => text.dependencies.map((dependency) => dependency.operationId));
  return [...created, ...(lifetime?.[0] === "pending" && lifetime[1] ? [lifetime[1]] : []), ...texts].filter(
    (operationId) => isOrderedMoveOperation({ operationId }),
  );
};

const strandedMoveEdits = async (
  operation: OrderedOperation,
  input: SourceHistory & {
    canonical: Reader;
    origins?: StrandedOrigin[];
    markers: () => Promise<OrderedRecord[]>;
    refusedMove: (operationId: string) => Promise<boolean>;
  },
) => {
  const candidates: OrderedOperation["edits"] = [];
  for (const edit of operation.edits) {
    if (input.origins?.some((origin) => origin.to === edit.recordId)) {
      candidates.push(edit);
      continue;
    }
    if (collectionItem(edit.recordId)) continue;
    // Only this device's own move that relay order refused strands its later edits.
    for (const operationId of reliedOnMoves(edit))
      if (await input.refusedMove(operationId)) {
        candidates.push(edit);
        break;
      }
  }
  if (!candidates.length) return [];
  const known = candidates.every((edit) => input.origins?.some((origin) => origin.to === edit.recordId))
    ? []
    : await input.markers();
  const sources = candidates.flatMap((edit) => {
    const origin = input.origins?.find((item) => item.to === edit.recordId);
    const from = origin?.from ?? movedFromItem(edit.recordId, known);
    const item = from && collectionItem(from);
    return from && item ? [{ edit, origin, from, item }] : [];
  });
  const prefixFor = await keyPrefixes(
    input.canonical,
    sources.map((source) => source.item),
  );
  const addresses = sources.map((source) => {
    const { scopeType, scopeId, name, itemId } = source.item;
    const prefix = prefixFor(scopeType, scopeId, name);
    const to =
      prefix === undefined ? source.edit.recordId : storageRecordId([scopeType, scopeId, "kv"], prefix + itemId);
    return { ...source, to };
  });
  const current = await input.canonical(addresses.flatMap(({ from, to }) => [from, to]));
  const edits: { originalId: string; edit: OrderedEdit }[] = [];
  for (const { edit, origin, from, to } of addresses) {
    const next = await strandedEdit(edit, from, current.get(from), current.get(to), input, origin);
    if (next) edits.push({ originalId: edit.recordId, edit: next });
  }
  return edits;
};

const appendCompanions = (
  edits: OrderedEdit[],
  originals: OrderedOperation["edits"],
  relocated: Set<string>,
  partialText: boolean,
) => {
  // Atomic saves also lost their unaffected edits. Preserve their original conditions and bases.
  for (const edit of originals) {
    if (relocated.has(edit.recordId) || partialText) continue;
    const condition = edit.condition && JSON.stringify(edit.condition);
    edits.push({
      ...edit,
      base: edit.base ?? null,
      ...(condition &&
        edit.condition &&
        ("stamps" in edit.condition ? { expectedRevision: condition } : { observedLifetime: edit.condition })),
    });
  }
};

/**
 * Re-author this device's own save that relay order refused or skipped because a collection move
 * deleted its items, or because the move that created the record it edited lost to another move.
 * Other refusals, and moves themselves, are not forwarded.
 */
export const forwardDisplacedSave = async (
  input: SourceHistory & {
    operation: OrderedOperation;
    refused: boolean;
    skipped: ReadonlySet<string>;
    canonical: Reader;
    views: Reader;
    origins?: StrandedOrigin[];
    requestIdentity: (operationId: string) => Promise<string | undefined>;
    /** Live collection markers, to map a moved record back to its collection item. */
    markers: () => Promise<OrderedRecord[]>;
    /** Whether this device's own move with this operation ID was refused in relay order. */
    refusedMove: (operationId: string) => Promise<boolean>;
  },
): Promise<Prepared | undefined> => {
  const { operation } = input;
  if (isOrderedMoveOperation(operation)) return undefined;
  const decided = input.refused
    ? operation
    : { ...operation, edits: operation.edits.filter((edit) => input.skipped.has(edit.recordId)) };
  const targets = await displacedTargets(decided, input.canonical, input);
  const edits = decided.edits.flatMap((edit): OrderedEdit[] => {
    const target = targets.get(edit.recordId);
    if (!target) return [];
    const changes = unwrappedChanges(edit.changes);
    const texts = (edit.texts ?? []).flatMap((text) =>
      text.path[0] === "value" && text.path[1] === "value"
        ? [{ ...text, path: ["value", ...text.path.slice(2)], dependencies: [] }]
        : [],
    );
    if (!changes.length && !texts.length && edit.deleted !== true) return [];
    return [
      {
        recordId: target.to,
        changes,
        ...(texts.length ? { texts } : {}),
        ...(edit.deleted === undefined ? {} : { deleted: edit.deleted }),
        base: target.base,
      },
    ];
  });
  const stranded = await strandedMoveEdits(decided, input);
  edits.push(...stranded.map((item) => item.edit));
  if (!edits.length) return undefined;
  appendCompanions(
    edits,
    decided.edits,
    new Set([...targets.keys(), ...stranded.map((item) => item.originalId)]),
    !input.refused && operation.edits.some((item) => item.texts?.length),
  );
  // An old and a new address in one atomic save may now denote the same record.
  // Such a group cannot preserve both original writes. Keep the relay's atomic skip.
  if (new Set(edits.map((edit) => edit.recordId)).size !== edits.length) return undefined;
  const views = await input.views(edits.map((edit) => edit.recordId));
  for (const edit of edits) {
    const view = views.get(edit.recordId);
    if (!view) continue;
    // A previous forward may already be canonical, or still pending in this transaction.
    // Accept its stamp only when this save actually observed the original operation.
    const original = decided.edits.find(
      (original) =>
        (targets.get(original.recordId)?.to ??
          stranded.find((item) => item.originalId === original.recordId)?.edit.recordId ??
          original.recordId) === edit.recordId,
    );
    if (original)
      await conditionForward(
        edit,
        original,
        view,
        targets.has(original.recordId),
        !!collectionItem(edit.recordId),
        input.requestIdentity,
      );
    if (
      original &&
      edit.base &&
      (targets.has(original.recordId) || stranded.some((item) => item.originalId === original.recordId))
    ) {
      const { version, exists, deleted, lifetime } = edit.base;
      edit.observedLifetime = { version, exists, deleted, lifetime };
    }
  }
  const operationId = `forward:${crypto.randomUUID()}:${operation.fingerprint}`;
  const forwarded = await prepareOrderedOperation({ operationId, edits }, views);
  return { operation: forwarded, identity: await forwardIdentity(operationId, operation.fingerprint) };
};
