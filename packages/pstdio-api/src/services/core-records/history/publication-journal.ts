import type { createSqliteCoreServices, HistoryChange, HistorySourceOwner } from "pstdio-db/sqlite";
import type { PrivateRecordOwner } from "../preferences-store";
import type { HistoryJournal } from "./publisher";

type LocalJournal = ReturnType<typeof createSqliteCoreServices>["history"];
const sameOwner = (left: HistorySourceOwner, right: HistorySourceOwner) =>
  left.managerOrigin === right.managerOrigin && left.accountId === right.accountId;
const sourceKey = (source: Pick<HistoryChange, "kind" | "id">) => Buffer.from(JSON.stringify([source.kind, source.id]));

/** One finite source attempt, with claim/adoption authority checked at the actual synchronous capture. */
export const createHistoryPublicationJournal = (input: {
  journal: Pick<LocalJournal, "change" | "owner" | "capture" | "ack">;
  source: HistoryChange;
  owner: HistorySourceOwner;
  adoption?: PrivateRecordOwner;
  signal?: AbortSignal;
}): HistoryJournal => {
  const source = { kind: input.source.kind, id: input.source.id, projectId: input.source.projectId };
  const owner = { ...input.owner };
  const adoption = input.adoption && { owner: { ...input.adoption.owner }, signal: input.adoption.signal };
  let answered = false;
  let attempted = false;
  let captured = false;
  let marker: HistoryChange | undefined;
  const matches = (kind: HistoryChange["kind"], id: string, revision: number, supplied: HistorySourceOwner) =>
    marker?.kind === kind && marker.id === id && marker.revision === revision && sameOwner(owner, supplied);
  return {
    pending(limit = 200, after) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("Invalid local history page");
      input.signal?.throwIfAborted();
      if (answered) return [];
      answered = true;
      if (after && Buffer.compare(sourceKey(source), sourceKey(after)) <= 0) return [];
      const current = input.journal.change(source.kind, source.id);
      if (!current || current.projectId !== source.projectId) return [];
      marker = { ...current };
      return [{ ...marker }];
    },
    capture(kind, id, revision, supplied) {
      input.signal?.throwIfAborted();
      if (attempted || !matches(kind, id, revision, supplied)) return null;
      attempted = true;
      const current = input.journal.change(kind, id);
      if (!current || current.projectId !== source.projectId || current.revision !== revision) return null;
      const claim = input.journal.owner(kind, id);
      if (claim) {
        if (claim.projectId !== source.projectId || !sameOwner(claim.owner, owner)) return null;
      } else if (!adoption || adoption.signal.aborted || !sameOwner(adoption.owner, owner)) return null;
      // No await or external callback separates this final point/lease check from the raw transaction.
      const result = input.journal.capture(kind, id, revision, owner);
      captured = result !== null;
      return result;
    },
    ack(kind, id, revision, supplied) {
      return captured && matches(kind, id, revision, supplied) && input.journal.ack(kind, id, revision, owner);
    },
  };
};
