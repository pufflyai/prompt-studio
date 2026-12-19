import { canonicalJson } from "pstdio-sync-contracts";
import { ownerKey } from "../../records/identity";
import { historyIdentity, historyItemId } from "./identity";
import type { HistoryLinkOwnership } from "./relations-owner";
import { historyAddress, historyDescriptor, historyLinksIn } from "./relations-state";
import type { HistoryLinkSource, HistoryRelationInput } from "./relations-types";

/** The local record remains the authority until a current canonical target owns this exact revision. */
export const createHistoryHandoff = (input: HistoryRelationInput, ownership: HistoryLinkOwnership) => {
  const canonicalCopy = (
    target: Awaited<ReturnType<typeof ownership.bind>>,
    links: ReturnType<typeof historyLinksIn>,
  ) => {
    if (!target?.row || target.row.deleted || target.row.vdeleted) return false;
    if (canonicalJson(historyLinksIn(target.row.canon ?? target.row.val)) !== canonicalJson(links)) return false;
    return !target.handle.store
      .pending()
      .some((entry) => entry.save.changes.some((edit) => edit.id === historyAddress(target.source)));
  };
  const sameLocal = (
    local: NonNullable<Awaited<ReturnType<typeof ownership.local>>>,
    revision: number,
    links: ReturnType<typeof historyLinksIn>,
  ) => {
    const latest = local.handle.store.get(historyAddress(local.source));
    return (
      !!latest &&
      !latest.vdeleted &&
      latest.rev === revision &&
      canonicalJson(historyLinksIn(latest.val)) === canonicalJson(links)
    );
  };
  const copy = async (source: HistoryLinkSource) => {
    const local = await ownership.local(source);
    if (!local?.row || local.row.vdeleted) return false;
    const claim = ownership.claimed(source);
    if (!claim) return false;
    const current = ownership.sourceRow(source);
    const change = input.local.history.change(source.kind, source.entityId);
    if (change?.deleted || (current && "deleted_at" in current && current.deleted_at !== null)) return false;
    const revision = local.row.rev;
    const links = structuredClone(historyLinksIn(local.row.val));
    const descriptor = historyDescriptor(source);
    const owner = ownership.privateOwner(source.projectId, claim.owner);
    const operationId = historyIdentity("handoff", [ownerKey(owner), descriptor, revision, links]);
    const result = await input.records.forOwner(owner).commit({
      operationId,
      edits: [
        {
          id: historyItemId(source.kind, source.deviceId, source.entityId),
          kind: `history-${source.kind}`,
          set: { "/links": links, "/localSource": descriptor },
        },
      ],
    });
    if (result.state !== "synced" && result.state !== "saved-locally") return false;
    if (result.state === "synced" && result.dropped?.length) return false;
    const target = await ownership.bind(source, owner);
    if (!canonicalCopy(target, links) || !sameLocal(local, revision, links)) return false;
    const removed = await input.records.forOwner(local.owner).commit({
      operationId: historyIdentity("handoff-retire", [ownerKey(owner), descriptor, revision, links]),
      edits: [
        {
          id: historyItemId(source.kind, source.deviceId, source.entityId),
          kind: `history-${source.kind}`,
          delete: true,
        },
      ],
    });
    return removed.state === "saved-locally" || removed.state === "synced";
  };
  return { copy };
};
