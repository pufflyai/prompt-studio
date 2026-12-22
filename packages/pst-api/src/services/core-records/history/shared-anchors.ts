import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { HistorySourceOwner } from "pst-db/sqlite";
import { ReadModelEngine } from "pstdio-records";
import { recordId, requestHash } from "../../records/identity";
import { anchorKey } from "../links-state";
import { resourceKey, sharedEdges } from "../resource-edge-reader";
import { historyReferenceId, historyReferenceSchema } from "./references";
import type { HistoryLinkSource, HistoryRelationInput } from "./relations-types";
import type { WorkspaceReadInput } from "./workspace-reads";

// The shared address omits the device. Only join it to the private row named by its public pointer.
export const sharedHistoryAnchors = async (
  input: HistoryRelationInput,
  source: HistoryLinkSource & { owner: HistorySourceOwner },
  options: { includeIncoming?: boolean; signal?: AbortSignal } = {},
) => {
  const { projectId, kind: type, entityId: id } = source;
  const owner = { projectId, ownerId: "core", signal: options.signal };
  if (!input.exists(owner)) return [];
  const handle = await input.open(owner);
  options.signal?.throwIfAborted();
  const pointer = handle.store.referenceItem(recordId("core", historyReferenceId(type, id)));
  if (!pointer) return [];
  const value = historyReferenceSchema.parse(pointer.val);
  if (pointer.kind !== "core/history-reference" || value.type !== type || value.id !== id)
    throw new Error("Invalid shared history reference");
  if (value.device.id !== source.deviceId || value.device.ownerId !== source.owner.accountId) return [];
  const resource = { projectId, type, id, extensionId: "pstdio" };
  const key = resourceKey(resource);
  const anchors = new Map<string, ResourceAnchor>();
  for (const edge of sharedEdges(handle, resource)) {
    if (resourceKey(edge.source) === key) anchors.set(anchorKey(edge.target), edge.target);
    else if (options.includeIncoming && resourceKey(edge.target) === key) {
      const anchor = { ...edge.source, role: edge.target.role };
      anchors.set(anchorKey(anchor), anchor);
    }
  }
  return [...anchors.values()];
};

// Private read models do not observe a reassignment or deletion of a shared pointer.
export const watchAnchorSource = async (input: WorkspaceReadInput, projectId: string, signal: AbortSignal) => {
  const owner = { projectId, ownerId: "core", signal };
  if (!input.exists(owner)) return () => !input.exists(owner);
  const handle = await input.open(owner);
  const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
  return () => input.peek(owner) === handle && clock === requestHash(ReadModelEngine.sourceClock(handle.store));
};
