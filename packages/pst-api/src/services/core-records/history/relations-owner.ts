import type { HistorySourceOwner } from "pst-db/sqlite";
import { canonicalJson } from "pst-sync-contracts";
import { ownerKey } from "../../records/identity";
import type { RecordsOwner } from "../../records/types";
import { historyIdentity, historyItemId, historyOwnerKey } from "./identity";
import { historyAddress, historyDescriptor } from "./relations-state";
import type { HistoryLinkBinding, HistoryLinkSource, HistoryRelationInput } from "./relations-types";

export const createHistoryLinkOwnership = (input: HistoryRelationInput) => {
  const unclaimedOwner = (projectId: string) => ({
    projectId,
    ownerId: "core" as const,
    space: { type: "local-unclaimed" as const },
  });
  const privateOwner = (projectId: string, owner: HistorySourceOwner) => ({
    projectId,
    ownerId: "core" as const,
    space: { type: "private" as const, userId: historyOwnerKey(owner) },
  });
  const claimed = (source: HistoryLinkSource) => {
    if (source.deviceId !== input.deviceId) throw new Error("Only this device has local source claims");
    const claim = input.local.history.owner(source.kind, source.entityId);
    if (claim && claim.projectId !== source.projectId) throw new Error("History source belongs to another project");
    return claim;
  };
  const sourceRow = (source: HistoryLinkSource) => {
    if (source.deviceId !== input.deviceId) return undefined;
    const row =
      source.kind === "session"
        ? input.local.sessions.get(source.entityId)
        : input.local.workspaces.get(source.entityId);
    if (row && row.project_id !== source.projectId) throw new Error("History source belongs to another project");
    return row;
  };
  const bind = async (source: HistoryLinkSource, owner: RecordsOwner, write = false) => {
    if (!write && !input.exists(owner)) return undefined;
    const handle = await input.open(owner);
    await handle.store.durable();
    return { source, owner, handle, row: handle.store.get(historyAddress(source)) } satisfies HistoryLinkBinding;
  };
  const local = (source: HistoryLinkSource, write = false) => bind(source, unclaimedOwner(source.projectId), write);
  const removed = (source: HistoryLinkSource) => {
    const current = sourceRow(source);
    const change = input.local.history.change(source.kind, source.entityId);
    if (change && change.projectId !== source.projectId) throw new Error("History change belongs to another project");
    return !!change?.deleted || !!(current && "deleted_at" in current && current.deleted_at !== null);
  };
  const claimForWrite = async (source: HistoryLinkSource, localBinding?: HistoryLinkBinding) => {
    const previous = claimed(source);
    if (previous) return previous;
    if (localBinding?.row?.vdeleted) throw new Error("A deleted history source owns this identity");
    const active = await input.privateOwner?.();
    if (!active) return undefined;
    active.signal.throwIfAborted();
    input.local.history.claim(source.kind, source.entityId, source.projectId, active.owner);
    const claim = claimed(source);
    if (!claim) throw new Error("History source claim was not retained");
    return claim;
  };
  const checkCreate = (bound: HistoryLinkBinding | undefined, source: HistoryLinkSource, create?: boolean) => {
    if (create && !sourceRow(source) && bound?.row?.val.projectId !== undefined)
      throw new Error("A previous history source owns this identity");
  };
  const resolve = async (source: HistoryLinkSource, options: { write?: boolean; create?: boolean } = {}) => {
    if (options.write && removed(source)) throw new Error("History source was deleted");
    const localBinding = await local(source);
    const claim = options.write ? await claimForWrite(source, localBinding) : claimed(source);
    if (localBinding?.row && !localBinding.row.vdeleted) {
      checkCreate(localBinding, source, options.create);
      return localBinding;
    }
    const bound = claim
      ? await bind(source, privateOwner(source.projectId, claim.owner), options.write)
      : await local(source, options.write);
    if (options.write && bound?.row?.vdeleted) throw new Error("A deleted history source owns this identity");
    checkCreate(bound, source, options.create);
    return bound;
  };
  const ensureDescriptor = async (bound: HistoryLinkBinding) => {
    const descriptor = historyDescriptor(bound.source);
    if (bound.row?.vdeleted) throw new Error("A deleted history source owns this identity");
    if (bound.row?.val.localSource && canonicalJson(bound.row.val.localSource) === canonicalJson(descriptor))
      return bound;
    const result = await input.records.forOwner(bound.owner).commit({
      operationId: historyIdentity("source", [ownerKey(bound.owner), descriptor]),
      edits: [
        {
          id: historyItemId(bound.source.kind, bound.source.deviceId, bound.source.entityId),
          kind: `history-${bound.source.kind}`,
          set: { "/localSource": descriptor },
        },
      ],
    });
    if (result.state === "refused") throw new Error("History source admission was refused");
    bound.row = bound.handle.store.get(historyAddress(bound.source));
    return bound;
  };
  const namespaces = async (source: HistoryLinkSource | { projectId: string }, exact?: HistorySourceOwner) => {
    const claim = "deviceId" in source && source.deviceId === input.deviceId ? claimed(source) : undefined;
    let owner = exact ?? claim?.owner;
    if (!owner) {
      const active = await input.privateOwner?.();
      active?.signal.throwIfAborted();
      owner = active?.owner;
    }
    const privateSpace = owner ? privateOwner(source.projectId, owner) : undefined;
    return {
      privateSpace,
      localSpace: unclaimedOwner(source.projectId),
      key: privateSpace ? ownerKey(privateSpace) : null,
    };
  };
  return { claimed, sourceRow, bind, local, resolve, ensureDescriptor, namespaces, privateOwner, unclaimedOwner };
};

export type HistoryLinkOwnership = ReturnType<typeof createHistoryLinkOwnership>;
