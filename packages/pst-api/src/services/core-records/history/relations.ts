import type { HistorySourceOwner } from "pstdio-db/sqlite";
import type { LocalKind, PrivateHistoryLinks } from "../links-types";
import { createHistoryHandoff } from "./relations-handoff";
import { createHistoryIncoming } from "./relations-incoming";
import { createHistoryLinkOwnership } from "./relations-owner";
import { createHistoryLinkReads } from "./relations-read";
import { createHistoryReconciliation } from "./relations-reconcile";
import { createRelatedHistory } from "./relations-related";
import { createHistoryRemoval } from "./relations-removal";
import { createHistoryRepair } from "./relations-repair";
import { type HistoryLinkSource, type HistoryRelationInput, localHistorySource } from "./relations-types";
import { createHistoryLinkWrites } from "./relations-write";

export const createHistoryRelations = (input: HistoryRelationInput) => {
  const ownership = createHistoryLinkOwnership(input);
  const incoming = createHistoryIncoming(input, ownership);
  const writes = createHistoryLinkWrites(input, ownership);
  const reads = createHistoryLinkReads(input, ownership, incoming);
  const removal = createHistoryRemoval(input, ownership, incoming);
  const handoff = createHistoryHandoff(input, ownership);
  const repair = createHistoryRepair(input, ownership, removal);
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
        options,
      ),
  };
  return {
    links,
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
    ) => input.admission.run(source.projectId, () => reads.read(source, options, source.owner)),
    handoff: (kind: LocalKind, projectId: string, id: string) =>
      input.admission.run(projectId, () => handoff.copy({ kind, projectId, entityId: id, deviceId: input.deviceId })),
  };
};
