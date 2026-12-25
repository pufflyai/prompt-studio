import type { HistorySourceOwner } from "pst-db/sqlite";
import { authorChanges } from "../../records/author";
import { linkFlags } from "../links-state";
import type { LocalLinkChange, LocalResource } from "../links-types";
import { isPrivateHostAnchor } from "../links-types";
import { historyItemId } from "./identity";
import type { HistoryIncoming } from "./relations-incoming";
import type { HistoryLinkOwnership } from "./relations-owner";
import { historySourceResource } from "./relations-read";
import { historyAddress, historyLinksIn, historyTarget } from "./relations-state";
import {
  type HistoryLinkBinding,
  type HistoryLinkSource,
  type HistoryRelationInput,
  localHistorySource,
} from "./relations-types";
import { writeHistoryLinks } from "./relations-write";

export const createHistoryRemoval = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  incoming: HistoryIncoming,
) => {
  const purge = async (
    target: HistoryLinkSource,
    owner?: HistorySourceOwner,
    options: { collectChanges?: boolean; signal?: AbortSignal } = {},
  ) => {
    const { signal } = options;
    signal?.throwIfAborted();
    const changes: LocalLinkChange[] = [];
    const reader = await incoming.forTarget(target, owner);
    signal?.throwIfAborted();
    let after: string | undefined;
    do {
      signal?.throwIfAborted();
      const page = await reader.page({ cleanup: true, limit: 200, after });
      signal?.throwIfAborted();
      for (const { binding, keys } of page.rows) {
        signal?.throwIfAborted();
        const links = structuredClone(historyLinksIn(binding.row!.val));
        for (const key of keys) {
          const anchor = historyTarget(target.projectId, key, links[key]);
          if (anchor && options.collectChanges !== false)
            changes.push({ source: historySourceResource(input, ownership, binding), target: anchor });
          delete links[key];
        }
        await writeHistoryLinks(binding, links);
        signal?.throwIfAborted();
      }
      after = page.next ?? undefined;
    } while (after);
    return changes;
  };
  const retire = async (bound: HistoryLinkBinding) => {
    if (bound.row?.vdeleted) return;
    const changes = [
      { id: historyAddress(bound.source), kind: `core/history-${bound.source.kind}`, del: true as const },
    ];
    if (bound.source.kind === "session")
      changes.push({
        id: `core:${historyItemId("queue", bound.source.deviceId, bound.source.entityId)}`,
        kind: "core/history-queue",
        del: true,
      });
    authorChanges(bound.handle, changes, { actor: "core.history.remove" });
    await bound.handle.store.durable();
  };
  const collectChanges = (bound: HistoryLinkBinding, resource: LocalResource, changes: LocalLinkChange[]) => {
    for (const [key, value] of Object.entries(historyLinksIn(bound.row?.val ?? {}))) {
      const target = historyTarget(resource.projectId, key, value);
      if (!target) continue;
      if (linkFlags(value).fromItem) changes.push({ source: resource, target });
      if (isPrivateHostAnchor(target) && linkFlags(value).fromTarget) {
        const { role, ...endpoint } = target;
        changes.push({ source: endpoint, target: { ...resource, role } });
      }
    }
  };
  const removeResource = async (resource: LocalResource) => {
    const source = localHistorySource(input.deviceId, resource);
    const claim = ownership.claimed(source);
    const changes = await purge(source, claim?.owner);
    const local = await ownership.local(source, !claim);
    const privateBinding = claim
      ? await ownership.bind(source, ownership.privateOwner(source.projectId, claim.owner), true)
      : undefined;
    for (const bound of [local, privateBinding]) {
      if (!bound) continue;
      collectChanges(bound, resource, changes);
      await retire(bound);
    }
    return changes;
  };
  return { purge, removeResource, retire };
};
