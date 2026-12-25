import type { RecordReadModelBundle, Records } from "@pstdio/sdk/extensions";
import { readStableTicketPage } from "./read-ticket-page";
export const legacyCollections = [
  "planner-attempts",
  "planner-attempts-v1-backup",
  "planner-attempt-events",
  "planner-review-threads",
  "planner-review-comments",
  "planner-attempt-selections",
  "planner-review-launch-claims",
  "planner-merge-completions",
] as const;

const page = { model: "attempts", fields: ["ticketId"], orderBy: [{ field: "ticketId", direction: "asc" }] } as const;
export const attemptModel = {
  id: "earlier-attempts",
  version: 1,
  models: {
    attempts: {
      kinds: ["planner-attempts"],
      fields: { ticketId: { type: "string", role: "key", path: ["value", "ticketId"] } },
    },
  },
  plans: {
    next: {
      ...page,
      parameters: { after: { type: "string" } },
      where: { field: "ticketId", op: "gt", value: { parameter: "after" } },
    },
    unowned: { ...page, where: { field: "ticketId", op: "empty" } },
  },
} as const satisfies RecordReadModelBundle;
export const attemptPage = ({ readModels }: Records, after?: string) =>
  readStableTicketPage(false, async () => {
    const prepared = await readModels.prepare({ bundle: attemptModel.id });
    try {
      const { binding } = prepared;
      const { selection } = await readModels.select(
        after === undefined ? { binding, plan: "unowned" } : { binding, plan: "next", args: { after } },
      );
      return await readModels.project({ selection, limit: after === undefined ? 100 : 1 });
    } finally {
      await prepared.close();
    }
  });
