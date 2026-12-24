import { expect } from "bun:test";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { migratePlannerStorage } from "./migrate-storage";
import { plannerStorage } from "./planner-storage.fixture";
import { reviewModel } from "./review-query-indexes";
import { deleteTicketReviewRequests } from "./review-request-storage";
import { testAtScale } from "./scale.fixture";

testAtScale(
  "ticket deletion removes only its requests in bounded pages, including malformed requests",
  async () => {
    const entries = Array.from({ length: 5000 }, (_, index) => {
      const id = `request-${String(index).padStart(4, "0")}`;
      return [id, { id, ticketId: index < 205 ? "selected" : "other" }] as const;
    });

    const storage = plannerStorage();
    const { records } = storage;
    const address = (kind: string, key: string) => projectCollectionItemId(records.projectId, kind, key);
    const request = "planner-review-requests",
      outcome = "planner-review-request-outcomes";
    for (let index = 0; index < entries.length; index += 100) {
      const edits = entries.slice(index, index + 100).flatMap(([key, value]) => [
        { id: address(request, key), kind: request, replace: { value } },
        { id: address(outcome, key), kind: outcome, replace: { value: { requestId: key } } },
      ]);
      expect((await records.commit({ operationId: records.ids.create(), edits })).state).not.toBe("refused");
    }
    await migratePlannerStorage({ storage });
    const index = await storage.records.readModels.prepare({ bundle: reviewModel.id });
    await index.close();
    return { storage, records, address, request, outcome };
  },
  async ({ storage, records, address, request, outcome }) => {
    const models = records.readModels;
    const project = models.project.bind(models);
    const windows: number[] = [];
    models.project = async (input, options) => {
      const page = await project(input, options);
      windows.push(page.rows.length);
      return page;
    };
    await deleteTicketReviewRequests(storage, "selected");
    expect(windows).toEqual([100, 100, 5, 0]);
    for (const kind of [request, outcome]) {
      expect(await records.get(address(kind, "request-0204"))).toBeUndefined();
      expect(await records.get(address(kind, "request-0205"))).toBeDefined();
      expect(await records.count({ kind })).toBe(4795);
    }
  },
);
