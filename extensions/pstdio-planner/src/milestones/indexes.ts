import type { StorageRecordIndex } from "@pstdio/sdk/extensions";

// Each placement records the milestone of one ticket.
export const milestoneIndexes: StorageRecordIndex[] = [
  {
    name: "timeline-placements",
    collection: "timeline.placements",
    fields: {
      ticketId: { path: ["ticketId"], type: "string" },
      deadlineId: { path: ["deadlineId"], type: "string" },
    },
    equality: ["ticketId", "deadlineId"],
  },
];
