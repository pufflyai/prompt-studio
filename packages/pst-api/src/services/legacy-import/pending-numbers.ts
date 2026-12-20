import { isDeepStrictEqual } from "node:util";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { applyVisible, flatten, type Json, type RecordState, type Save, visible } from "pstdio-records";
import type { OrderedOperation } from "pstdio-sync/records";
import { parsePrefix, prefixId } from "../core-records/resource-numbers/model";
import { recordId } from "../records/identity";

export const pendingAllocation = (operation: OrderedOperation, save: Save) => {
  if (
    operation.supersedes?.length ||
    operation.edits.some(
      (edit) => !edit.base || edit.base.exists || edit.condition || edit.deleted || edit.texts?.length,
    )
  )
    throw new Error("Unsupported pending number operation");
  const numbers = save.changes.map((change) => applyVisible({}, change, {}));
  const first = numbers[0]!;
  if (
    typeof first.extensionId !== "string" ||
    typeof first.value !== "number" ||
    numbers.some(
      (n, i) =>
        n.extensionId !== first.extensionId ||
        n.kind !== first.kind ||
        n.prefix !== first.prefix ||
        n.value !== Number(first.value) + i,
    )
  )
    throw new Error("Invalid pending number sequence");
  const prefix = parsePrefix({
    extensionId: canonicalExtensionId(first.extensionId),
    resourceKind: first.kind,
    prefix: first.prefix,
    next: first.value + numbers.length,
  });
  save.changes.push({
    id: recordId("core", prefixId(prefix.prefix)),
    kind: "core/resource-prefix",
    set: flatten(prefix),
  });
};

export const verifyPendingFloors = (metadata: RecordState[], queue: Map<string, Save[]>) => {
  for (const prefix of metadata) {
    if (prefix.kind !== "core/resource-prefix") continue;
    const saves = queue.get(prefix.id);
    if (!saves && prefix.canon === null) continue;
    const base =
      prefix.canon && Object.keys(prefix.canon).length ? { ...prefix, val: prefix.canon, canon: null } : undefined;
    const expected = visible(prefix.id, prefix.kind, base, saves);
    if (prefix.canon === null || !isDeepStrictEqual(expected, prefix))
      throw new Error("Pending allocation floor mismatch");
    queue.delete(prefix.id);
  }
};

export const pendingNumberRecord = (queue: Map<string, Save[]>, id: string, value: Json, record: RecordState) => {
  const key = recordId("pstdio", id);
  const saves = queue.get(key) ?? [];
  const changes = saves.flatMap((save) => save.changes.filter((change) => change.id === key));
  if (saves.length !== 1 || changes.length !== 1 || !isDeepStrictEqual(applyVisible({}, changes[0]!, {}), value))
    throw new Error("Unverified pending number allocation");
  queue.delete(key);
  // Replace the released address in place so the enclosing save keeps its position and atomicity.
  Object.assign(changes[0]!, { id: record.id, kind: record.kind, set: flatten(record.val) });
  return visible(record.id, record.kind, undefined, saves)!;
};
