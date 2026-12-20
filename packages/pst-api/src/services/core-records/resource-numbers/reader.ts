import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { ResourceIdentity } from "pst-api-contracts/extension-kernel";
import { recordId } from "../../records/identity";
import type { SpaceHandle } from "../../records/service";
import {
  allocationKey,
  numberId,
  numberIdentity,
  numberRecordId,
  parseNumber,
  type ResourceNumberValue,
  shorthandAddress,
} from "./model";

export interface NumberResource {
  projectId: string;
  extensionId: string;
  kind: string;
  id: string;
  signal?: AbortSignal;
}
export type OpenNumberSpace = (projectId: string) => Promise<SpaceHandle>;

export const allocationRows = (handle: SpaceHandle, extensionId: string, operationId: string) => {
  const page = handle.store.query({
    kind: "core/resource-number",
    where: { extensionId, operationKey: allocationKey(extensionId, operationId) },
    orderBy: "resourceId",
    limit: 1000,
  });
  if (page.next) throw new Error("operation_outcome_unknown");
  return page.rows.map((row) => parseNumber(row.val)).sort((a, b) => a.ordinal - b.ordinal);
};

export const createNumberReader = (open: OpenNumberSpace) => {
  const ready = async (input: { projectId: string; signal?: AbortSignal }) => {
    input.signal?.throwIfAborted();
    const handle = await open(input.projectId);
    await handle.store.durable();
    input.signal?.throwIfAborted();
    return handle;
  };
  const stored = (handle: SpaceHandle, input: NumberResource) => {
    const id = numberId(canonicalExtensionId(input.extensionId), input.kind, input.id);
    const row = handle.store.get(recordId("core", id));
    return !row || row.vdeleted ? undefined : parseNumber(row.val);
  };
  const live = (handle: SpaceHandle, value: ResourceNumberValue | undefined) => {
    if (!value || value.removed) return undefined;
    // Released allocations could exist independently of a backing record.
    if (value.legacyRecordId === null) return value;
    const item = handle.store.get(recordId(value.extensionId, numberRecordId(value)));
    return item && !item.vdeleted && item.kind === `${value.extensionId}/${value.recordKind}` ? value : undefined;
  };
  const identity = async (input: NumberResource) => {
    const handle = await ready(input);
    const value = live(handle, stored(handle, input));
    return value ? numberIdentity(value) : null;
  };
  return {
    identity,
    async identityMany(input: Omit<NumberResource, "id"> & { ids: string[] }) {
      if (!Array.isArray(input.ids) || input.ids.length > 100) throw new Error("Read at most100 identities");
      const handle = await ready(input);
      return input.ids.map((id) => {
        const value = live(handle, stored(handle, { ...input, id }));
        return value ? numberIdentity(value) : null;
      });
    },
    async resourceItem(input: NumberResource) {
      const handle = await ready(input);
      const value = stored(handle, input);
      if (!value) return undefined;
      if (value.legacyRecordId === null || !live(handle, value)) throw new Error("resource_item_unavailable");
      return { ownerId: value.extensionId, kind: value.recordKind, id: numberRecordId(value) };
    },
    async findByShorthand(input: Omit<NumberResource, "id"> & { shorthand: string }) {
      if (!/^[A-Z][A-Z0-9]{0,15}-[1-9]\d*$/.test(input.shorthand)) return [];
      const handle = await ready(input);
      const owner = canonicalExtensionId(input.extensionId);
      const found = new Map<string, ResourceIdentity>();
      for (const role of ["current", "alias"]) {
        let after: [string, string, string] | undefined;
        do {
          const page = handle.store.referencePage({
            id: recordId("core", shorthandAddress(input.shorthand)),
            dir: "in",
            role,
            owner: "core",
            kind: "core/resource-number",
            limit: 200,
            after,
          });
          for (const ref of page.rows) {
            const value = live(handle, parseNumber(handle.store.get(ref.src)?.val));
            if (value && value.extensionId === owner && value.resourceKind === input.kind)
              found.set(value.resourceId, numberIdentity(value));
          }
          after = page.next ?? undefined;
        } while (after);
      }
      return [...found.values()];
    },
  };
};
