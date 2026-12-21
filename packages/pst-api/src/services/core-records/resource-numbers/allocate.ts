import { createStorageMigration } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type {
  ExtensionAssetsApi,
  ResourceAllocateInput,
  ResourceAllocateManyInput,
  ResourceRecordInput,
} from "pst-api-contracts/extension-kernel";
import { assetsIn } from "../../records/asset-references";
import { authorChanges } from "../../records/author";
import { prepareEdits } from "../../records/edits";
import { kindName, operationId, recordId, requestHash } from "../../records/identity";
import type { SpaceHandle } from "../../records/service";
import type { RecordsOwner } from "../../records/types";
import {
  allocationKey,
  initialNumberLinks,
  numberId,
  numberIdentity,
  parsePrefix,
  prefixId,
  type ResourceNumberValue,
  type ResourcePrefixValue,
} from "./model";
import { allocationRows, type OpenNumberSpace } from "./reader";

interface AllocationOwner {
  projectId: string;
  extensionId: string;
  prefix: string;
  signal?: AbortSignal;
}
export type NumberAllocation = AllocationOwner & ResourceAllocateInput;
export type NumberAllocations = AllocationOwner & ResourceAllocateManyInput;
export interface NumberAllocatorInput {
  open: OpenNumberSpace;
  deviceId: string;
  serial: <T>(projectId: string, run: () => Promise<T>) => Promise<T>;
  assets: (owner: RecordsOwner) => ExtensionAssetsApi;
}

const replay = (
  handle: SpaceHandle,
  id: string,
  owner: string,
  operation: string,
  fingerprint: string,
  count: number,
) => {
  const admission = handle.replica.admission(id);
  if (admission && admission.fingerprint !== fingerprint) throw new Error("operation_id_reused");
  const outcome = handle.store.outcome(id);
  if (outcome?.status === "refused") throw new Error("resource_allocation_refused", { cause: outcome.detail });
  const rows = allocationRows(handle, owner, operation);
  if (rows.length) {
    if (rows.some((row) => row.requestFingerprint !== fingerprint)) throw new Error("operation_id_reused");
    if (rows.length !== count) throw new Error("operation_outcome_unknown");
    return rows.map(numberIdentity);
  }
  if (admission) throw new Error("operation_outcome_unknown");
};
const chosenPrefix = (handle: SpaceHandle, input: NumberAllocations) => {
  const rows = handle.store.query({
    kind: "core/resource-prefix",
    where: { extensionId: input.extensionId, resourceKind: input.kind },
    limit: 2,
  }).rows;
  if (rows.length > 1) throw new Error("Invalid resource prefix ownership");
  const prefix = rows[0] ? parsePrefix(rows[0].val).prefix : input.prefix;
  if (!/^[A-Z][A-Z0-9]{0,15}$/.test(prefix) || prefix === "WS") throw new Error("Invalid or reserved resource prefix");
  const row = handle.store.get(recordId("core", prefixId(prefix)));
  if (!row)
    return { prefix, extensionId: input.extensionId, resourceKind: input.kind, next: 1 } satisfies ResourcePrefixValue;
  const current = parsePrefix(row.val);
  if (current.extensionId !== input.extensionId || current.resourceKind !== input.kind)
    throw new Error(`resource_prefix_owned: ${prefix} belongs to ${current.extensionId} (${current.resourceKind})`);
  return current;
};
const createNumbers = (
  input: NumberAllocations,
  records: ResourceRecordInput[],
  prefix: ResourcePrefixValue,
  fingerprint: string,
) => {
  const ids = createStorageMigration([input.projectId, input.extensionId, "resource-allocation", input.operationId]);
  const seen = new Set<string>();
  return records.map((request, ordinal) => {
    if (request.id !== undefined && request.idPrefix !== undefined) throw new Error("Choose id or idPrefix");
    const id = request.id ?? ids.id(String(ordinal), request.idPrefix);
    recordId(input.extensionId, id);
    if (seen.has(id)) throw new Error("Resource IDs must be unique within an allocation");
    seen.add(id);
    const value: ResourceNumberValue = {
      extensionId: input.extensionId,
      resourceKind: input.kind,
      resourceId: id,
      recordKind: request.record.kind,
      prefix: prefix.prefix,
      value: prefix.next + ordinal,
      aliases: [],
      removed: false,
      operationKey: allocationKey(input.extensionId, input.operationId),
      requestFingerprint: fingerprint,
      ordinal,
      links: {},
    };
    value.links = initialNumberLinks(value);
    return value;
  });
};

export const createNumberAllocator = (deps: NumberAllocatorInput) => {
  const allocateMany = async (request: NumberAllocations) => {
    const input = {
      ...request,
      extensionId: canonicalExtensionId(request.extensionId),
      records: structuredClone(request.records),
    };
    if (!Array.isArray(input.records) || input.records.length < 1 || input.records.length > 1000)
      throw new Error("Allocate 1 to 1000 resource records");
    kindName(input.extensionId, input.kind);
    const fingerprint = requestHash([input.kind, input.records]);
    const id = operationId(deps.deviceId, input.extensionId, input.operationId);
    return deps.serial(input.projectId, async () => {
      input.signal?.throwIfAborted();
      const handle = await deps.open(input.projectId);
      await handle.store.durable();
      const previous = replay(handle, id, input.extensionId, input.operationId, fingerprint, input.records.length);
      if (previous) return previous;
      await deps
        .assets({ projectId: input.projectId, ownerId: input.extensionId, signal: input.signal })
        .verifyComplete(assetsIn(input.records));
      input.signal?.throwIfAborted();
      const prefix = chosenPrefix(handle, input);
      const numbers = createNumbers(input, input.records, prefix, fingerprint);
      for (const value of numbers)
        if (
          handle.store.get(recordId(input.extensionId, value.resourceId)) ||
          handle.store.get(recordId("core", numberId(input.extensionId, input.kind, value.resourceId)))
        )
          throw new Error("resource_exists");
      if (!Number.isSafeInteger(prefix.next + numbers.length)) throw new Error("resource_number_exhausted");
      const changes = prepareEdits(
        handle,
        input.extensionId,
        numbers.map((value, index) => ({
          id: value.resourceId,
          kind: value.recordKind,
          replace: input.records[index]!.record.value,
        })),
      );
      changes.push(
        ...prepareEdits(handle, "core", [
          {
            id: prefixId(prefix.prefix),
            kind: "resource-prefix",
            replace: { ...prefix, next: prefix.next + numbers.length },
          },
          ...numbers.map((value) => ({
            id: numberId(value.extensionId, value.resourceKind, value.resourceId),
            kind: "resource-number",
            replace: value,
          })),
        ]),
      );
      authorChanges(handle, changes, {
        id,
        admission: {
          fingerprint,
          result: {
            type: "resource-allocation/v1",
            ids: numbers.map((value) => value.resourceId),
            localOnly: !!handle.replica.orderer?.immediate,
          },
        },
      });
      await handle.store.durable();
      return replay(handle, id, input.extensionId, input.operationId, fingerprint, numbers.length)!;
    });
  };
  return {
    allocateMany,
    allocate: async (input: NumberAllocation) =>
      (
        await allocateMany({ ...input, records: [{ record: input.record, id: input.id, idPrefix: input.idPrefix }] })
      )[0]!,
  };
};
