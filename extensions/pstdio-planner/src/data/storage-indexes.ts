import type { ExtensionStorageApi, StorageRecordIndex } from "@pstdio/sdk/extensions";
import { placementIndexes } from "../timeline/commands/placement-indexes";
import { attemptQueryIndexes } from "./attempt-queries";
import { autoBuildDispatchIndex } from "./auto-build-dispatches";
import { reviewRequestLinkIndexes } from "./auto-build-request-links";
import { definitionIndexes, legacyCleanupIndexes } from "./definition-query";
import { mergeTicketIndex } from "./merge-ticket-query";
import { migratePlannerStorage } from "./migrate-storage";
import { plannerNavigationIndexes } from "./navigation-queries";
import { reviewQueryIndexes } from "./review-query-indexes";
import { reviewThreadIndex } from "./review-thread-page";
import { TICKET_KEY_PREFIX, TICKETS_COLLECTION } from "./ticket-record-address";
import { ticketSelectionIndexes } from "./ticket-selection";
import { ticketViewIndex } from "./ticket-view-index";

// An override cannot run a Cloud publication's pending migration. Probe one old item so a
// long-lived override also switches to records when the owning device's move arrives.
const probe: StorageRecordIndex = {
  name: "unmigrated-planner-tickets",
  collection: TICKETS_COLLECTION,
  fields: { id: { path: ["id"], type: "string" } },
};
// defineIndexes replaces the owner's declaration. Every entry point must install the same set.
export const plannerStorageIndexes = () => [
  ...plannerNavigationIndexes,
  ...ticketSelectionIndexes,
  ...attemptQueryIndexes,
  ...reviewQueryIndexes,
  ...placementIndexes,
  ticketViewIndex,
  ...definitionIndexes,
  ...legacyCleanupIndexes,
  mergeTicketIndex,
  autoBuildDispatchIndex,
  ...reviewRequestLinkIndexes,
  reviewThreadIndex,
  probe,
];
const declarations = (legacy: boolean) => [
  ...plannerStorageIndexes().map((index): StorageRecordIndex => {
    if (!legacy || index.keyPrefix !== TICKET_KEY_PREFIX) return index;
    const { keyPrefix, countBy: _counts, ...rest } = index;
    const moving = { collection: TICKETS_COLLECTION, movedToKeyPrefix: keyPrefix };
    return { ...rest, ...moving };
  }),
];
const prepared = new WeakMap<ExtensionStorageApi, boolean>();
const preparing = new WeakMap<ExtensionStorageApi, Promise<boolean>>();
export const preparePlannerIndexes = (storage: ExtensionStorageApi): Promise<boolean> => {
  const running = preparing.get(storage);
  if (running) return running;
  const run = (async () => {
    await migratePlannerStorage({ storage });
    if (!prepared.has(storage)) {
      await storage.records.defineIndexes(declarations(false));
      prepared.set(storage, false);
    }
    const legacy = (await storage.records.query({ index: probe.name, fields: [], limit: 1 })).records.length > 0;
    if (prepared.get(storage) !== legacy) {
      await storage.records.defineIndexes(declarations(legacy));
      prepared.set(storage, legacy);
    }
    return legacy;
  })().finally(() => preparing.delete(storage));
  preparing.set(storage, run);
  return run;
};
