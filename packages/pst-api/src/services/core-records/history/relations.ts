import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import type { HistorySourceOwner } from "pst-db/sqlite";
import { linkFlags } from "../links-state";
import type { LocalKind, LocalResource, PrivateHistoryLinks } from "../links-types";
import { historyReferenceReader } from "./references";
import { createHistoryHandoff } from "./relations-handoff";
import { createHistoryIncoming } from "./relations-incoming";
import { createHistoryLinkOwnership } from "./relations-owner";
import { createHistoryLinkReads } from "./relations-read";
import { createHistoryReconciliation } from "./relations-reconcile";
import { createRelatedHistory } from "./relations-related";
import { createHistoryRemoval } from "./relations-removal";
import { createHistoryRepair } from "./relations-repair";
import { historyLinksIn, historyResource } from "./relations-state";
import {
  type HistoryLinkBinding,
  type HistoryLinkSource,
  type HistoryRelationInput,
  localHistorySource,
} from "./relations-types";
import { createHistoryLinkWrites } from "./relations-write";
import { sharedHistoryAnchors } from "./shared-anchors";

export const createHistoryRelations = (input: HistoryRelationInput) => {
  const ownership = createHistoryLinkOwnership(input);
  const incoming = createHistoryIncoming(input, ownership);
  const writes = createHistoryLinkWrites(input, ownership);
  const reads = createHistoryLinkReads(input, ownership, incoming);
  const removal = createHistoryRemoval(input, ownership, incoming);
  const handoff = createHistoryHandoff(input, ownership);
  const repair = createHistoryRepair(input, ownership, removal);
  function* hostRoles(binding: HistoryLinkBinding, keys: string[], incomingOnly: boolean) {
    if (binding.source.deviceId !== input.deviceId) return;
    const links = historyLinksIn(binding.row!.val);
    for (const key of keys) {
      if (!linkFlags(links[key])[incomingOnly ? "fromItem" : "fromTarget"]) continue;
      yield {
        ...historyResource(binding.source),
        role: key.slice(0, key.indexOf(":")) as ResourceAnchor["role"],
      };
    }
  }
  const links: PrivateHistoryLinks = {
    ...writes,
    removeResource: removal.removeResource,
    relatedLocalIds: createRelatedHistory(input, incoming),
    readAnchors: (kind, projectId, id, options) =>
      reads.read(
        localHistorySource(input.deviceId, {
          type: kind,
          projectId,
          id,
          extensionId: "pstdio",
        }),
        { ...options, localView: true },
      ),
  };
  return {
    links,
    upsertDeviceAnchors: writes.upsert,
    fromHost: writes.fromHost,
    async *hostAnchors(resource: LocalResource, incomingOnly: boolean) {
      const reader = await incoming.forHost(resource.projectId, resource);
      let after: string | undefined;
      do {
        const page = await reader.page({ limit: 100, after });
        for (const row of page.rows) yield* hostRoles(row.binding, row.keys, incomingOnly);
        after = page.next ?? undefined;
      } while (after);
    },
    reference: historyReferenceReader(input.records),
    readDeviceAnchors: (ref: LocalResource, incomingOnly: boolean) =>
      reads.read(localHistorySource(input.deviceId, ref), { incomingOnly }),
    requireDeviceSource: (ref: LocalResource) => {
      if (ref.device && ref.device.id !== input.deviceId) throw new Error("Cannot edit another device's history");
      if (!ownership.sourceRow(localHistorySource(input.deviceId, ref))) throw new Error("History source not found");
    },
    reconcile: createHistoryReconciliation(input, ownership, handoff, repair),
    repair: (projectId: string, owner?: HistorySourceOwner) =>
      input.records.withProjectAdmission(projectId, "history-reference-repair", () => repair.repair(projectId, owner)),
    repairChanged: (projectId: string, owner: HistorySourceOwner, ids: readonly string[]) =>
      input.records.withProjectAdmission(projectId, "history-reference-repair", () =>
        repair.repairChanged(projectId, owner, ids),
      ),
    readHistoryAnchors: (
      source: HistoryLinkSource & { owner: HistorySourceOwner },
      options?: { includeIncoming?: boolean; signal?: AbortSignal },
    ) =>
      input.admission.run(source.projectId, async () => {
        const privateLinks = await reads.read(source, options, source.owner);
        const shared = await sharedHistoryAnchors(input, source, options);
        return [...privateLinks, ...shared];
      }),
    handoff: (kind: LocalKind, projectId: string, id: string) =>
      input.admission.run(projectId, () => handoff.copy({ kind, projectId, entityId: id, deviceId: input.deviceId })),
  };
};
