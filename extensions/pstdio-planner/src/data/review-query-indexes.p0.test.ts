import { expect, test } from "bun:test";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import type { JsonObject } from "@pstdio/sdk/extensions";
import { plannerStorage } from "./planner-storage.fixture";
import { readReviewCounts } from "./review-query-counts";
import { ticketOrderModel } from "./ticket-order-model";

test("review attention uses canonical outcome keys and validates responses before paging", async () => {
  const storage = plannerStorage();
  const actor = { type: "human", id: "person", displayName: "Person" };
  const request = (id: string, ticketId: string) => ({
    id,
    ticketId,
    title: "Review",
    instructions: "Choose",
    requestedAt: "now",
    requestedBy: actor,
    context: { reason: null, workspaceId: null, sessionId: null, relatedSessionId: null, attemptRevision: null },
    request: {
      kind: "decision",
      questions: [
        {
          id: "question",
          label: "Question",
          required: true,
          input: { kind: "single-choice", options: [{ id: "yes", label: "Yes" }] },
        },
      ],
    },
  });
  const { records } = storage;
  const put = async (kind: string, key: string, value: JsonObject) => {
    const id = projectCollectionItemId(records.projectId, kind, key);
    await records.commit({ operationId: records.ids.create(), edits: [{ id, kind, replace: { value } }] });
  };
  const outcome = (key: string, value: JsonObject) => put("planner-review-request-outcomes", key, value);
  for (let i = 0; i < 12; i++) {
    await records.commit({
      operationId: records.ids.create(),
      edits: [{ kind: "ticket", id: `ticket-${i}`, replace: { id: `ticket-${i}` } }],
    });
    await put("planner-review-requests", `request-${i}`, request(`request-${i}`, `ticket-${i}`));
    await outcome(`request-${i}`, {
      requestId: "untrusted copied field",
      kind: "answered",
      at: "now",
      by: actor,
      response: { answers: { question: i === 9 ? "invalid" : "yes" } },
    });
  }
  const attention = async () => {
    const models = records.readModels;
    const prepared = await models.prepare({ bundle: ticketOrderModel.id });
    try {
      const { selection } = await models.select({ binding: prepared.binding, plan: "attention" });
      const page = await models.project({ selection, limit: 1 });
      const { count } = await models.summarize({ selection, summary: "total" });
      return { ids: page.rows.map((row) => row.fields.logical), more: !!page.after, count };
    } finally {
      await prepared.close();
    }
  };
  expect(await attention()).toEqual({ ids: ["ticket-9"], more: false, count: 1 });
  const ids = Array.from({ length: 102 }, (_, i) => `ticket-${i}`);
  const counts = await readReviewCounts(storage, ids);
  expect(counts.get("ticket-0")).toEqual({ total: 1, pending: 0, answered: 1 });
  expect(counts.get("ticket-9")).toEqual({ total: 1, pending: 1, answered: 0 });
  expect(counts.get("ticket-101")).toEqual({ total: 0, pending: 0, answered: 0 });
  await outcome("request-9", { kind: "cancelled", reason: "No longer needed", at: "now", by: actor });
  expect((await attention()).count).toBe(0);
  expect((await readReviewCounts(storage, ids)).get("ticket-9")).toEqual({ total: 1, pending: 0, answered: 0 });
});
