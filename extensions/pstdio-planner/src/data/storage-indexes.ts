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
  equality: ["id"],
  fields: { id: { path: ["id"], type: "string" } },
};
// defineIndexes replaces the owner's declaration. Every entry point must install the same set.
const indexes = () => [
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
// Keep declarations identical for all handles for this owner. Native rows retain the
// count index used by large boards; mixed views favor a live legacy ticket on collision.
export const nativeTicketViewIndex = "ticket-view-native";
export const plannerStorageIndexes = (): StorageRecordIndex[] => [
  ...indexes().map((index): StorageRecordIndex => {
    if (index.keyPrefix !== TICKET_KEY_PREFIX) return index;
    const { keyPrefix, countBy: _counts, ...rest } = index;
    return { ...rest, collection: TICKETS_COLLECTION, movedToKeyPrefix: keyPrefix };
  }),
  { ...ticketViewIndex, name: nativeTicketViewIndex },
];

const preparing = new WeakMap<ExtensionStorageApi, Promise<void>>();
export const preparePlannerIndexes = async (storage: ExtensionStorageApi) => {
  await migratePlannerStorage({ storage });
  const existing = preparing.get(storage);
  if (existing) return existing;
  const run = storage.records.defineIndexes(plannerStorageIndexes()).catch((error: unknown) => {
    preparing.delete(storage);
    throw error;
  });
  preparing.set(storage, run);
  return run;
};

const legacyTicketFilter = (id: string) => ({
  index: probe.name,
  where: { field: "id", op: "eq" as const, value: id },
});

export const hasLegacyTicket = async (storage: ExtensionStorageApi, id: string) => {
  await preparePlannerIndexes(storage);
  return (await storage.records.aggregate(legacyTicketFilter(id))).count > 0;
};

export const legacyTicketAddress = async (storage: ExtensionStorageApi, id: string) => {
  if (!(await hasLegacyTicket(storage, id))) return undefined;
  const { records } = await storage.records.query({
    ...legacyTicketFilter(id),
    fields: [],
    limit: 1,
  });
  return records[0]?.recordId;
};

export const boardTicketIndex = async (storage: ExtensionStorageApi) =>
  (await storage.records.query({ index: probe.name, fields: [], limit: 1 })).records.length
    ? ticketViewIndex.name
    : nativeTicketViewIndex;
