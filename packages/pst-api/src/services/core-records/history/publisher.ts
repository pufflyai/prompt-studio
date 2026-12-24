import type { ApprovalRequest } from "pst-api-contracts";
import type { HistoryCapture, HistoryChange, HistorySourceOwner } from "pst-db/sqlite";
import { jsonSchema } from "pst-sync-contracts";
import type { RecordsService } from "../../records/types";
import { prepareHistoryEdits } from "./capture-edits";
import { historyIdentity, historyOwnerKey } from "./identity";

export interface HistoryJournal {
  pending(limit?: number, after?: Pick<HistoryChange, "kind" | "id">): HistoryChange[];
  /** Synchronously capture the row, file metadata and revision in one app read transaction. */
  capture(kind: HistoryChange["kind"], id: string, revision: number, owner: HistorySourceOwner): HistoryCapture | null;
  ack(kind: HistoryChange["kind"], id: string, revision: number, owner: HistorySourceOwner): boolean;
}
export interface HistoryPublisherInput {
  records: RecordsService;
  journal: HistoryJournal;
  deviceId: string;
  owner: HistorySourceOwner;
  signal?: AbortSignal;
  pendingApprovals?: (id: string) => ApprovalRequest[];
  publishReference?: (change: HistoryChange, owner: HistorySourceOwner, signal: AbortSignal) => Promise<void>;
  onSkipped?: (change: HistoryChange) => void;
}

export const createHistoryPublisher = (input: HistoryPublisherInput) => {
  const sourceOwner = { managerOrigin: input.owner.managerOrigin, accountId: input.owner.accountId };
  const userId = historyOwnerKey(sourceOwner);
  const controller = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, controller.signal]) : controller.signal;
  let running: Promise<{ committed: number; acknowledged: number; skipped: number }> | undefined;

  const publish = async (capture: HistoryCapture) => {
    const change = capture.change;
    if (!change.projectId) return false;
    signal.throwIfAborted();
    const owner = {
      projectId: change.projectId,
      ownerId: "core",
      space: { type: "private" as const, userId },
      signal,
    };
    const records = input.records.forOwner(owner);
    const assets = input.records.forAssets(owner);
    const source = {
      projectId: change.projectId,
      userId,
      deviceId: input.deviceId,
      entityId: change.id,
      revision: change.revision,
    };
    // Take the approval snapshot alongside the matching journal capture,
    // before waiting for transcript staging or any other asynchronous work.
    const approvals = capture.kind === "session" && !change.deleted ? input.pendingApprovals?.(change.id) : undefined;
    const prepared = await prepareHistoryEdits({ capture, source, assets, signal, approvals });
    let committed = false;
    try {
      signal.throwIfAborted();
      // Include the complete payload so an independent file/ref change cannot rebind an old identity.
      const operationId = historyIdentity("commit", jsonSchema.parse([source, prepared.edits]));
      const outcome = await records.commit({ operationId, edits: prepared.edits });
      if (outcome.state === "refused") throw new Error("Private history commit was refused");
      committed = true;
      // Do not acknowledge the local journal until both durable writes succeed.
      await input.publishReference?.(change, sourceOwner, signal);
      // Records.commit is locally durable. A newer app revision deliberately survives this CAS.
      return input.journal.ack(change.kind, change.id, change.revision, sourceOwner);
    } catch (error) {
      if (!committed) {
        try {
          await prepared.cancel();
        } catch (cleanup) {
          throw new AggregateError([error, cleanup], "History publication and asset cleanup failed");
        }
      }
      throw error;
    }
  };

  const publishPage = async (
    page: HistoryChange[],
    result: { committed: number; acknowledged: number; skipped: number },
  ) => {
    let progress = false;
    for (const change of page) {
      signal.throwIfAborted();
      // Capture durably claims an unclaimed source before any Records or asset work; another account gets null.
      const capture = input.journal.capture(change.kind, change.id, change.revision, sourceOwner);
      if (!capture) {
        result.skipped++;
        input.onSkipped?.(change);
        continue;
      }
      if (!capture.change.projectId) {
        result.skipped++;
        input.onSkipped?.(change);
        continue;
      }
      const acknowledged = await publish(capture);
      result.committed++;
      result.acknowledged += Number(acknowledged);
      progress = true;
    }
    return progress;
  };
  const drain = () => {
    if (running) return running;
    running = (async () => {
      const result = { committed: 0, acknowledged: 0, skipped: 0 };
      let after: Pick<HistoryChange, "kind" | "id"> | undefined;
      while (true) {
        signal.throwIfAborted();
        const page = input.journal.pending(200, after);
        if (!page.length) return result;
        // Keep unexpected markers for repair and seek past them; the next drain restarts at the beginning.
        if (!(await publishPage(page, result))) after = page[page.length - 1];
      }
    })().finally(() => {
      running = undefined;
    });
    return running;
  };
  return {
    drain,
    async close() {
      controller.abort(new Error("History publisher closed"));
      await running?.catch(() => {});
    },
  };
};
