import { afterEach } from "bun:test";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { attemptModel } from "./attempt-model";
import { boardModel } from "./board-model";
import { milestoneProgressModel } from "./milestone-progress";
import { plannerKinds } from "./planner-kinds";
import { reviewModel } from "./review-query-indexes";
import { laneModel } from "./ticket-lane-model";
import { ticketColumnModel, ticketOrderModel } from "./ticket-order-model";
import { suggestionModel } from "./ticket-suggestions";

const fixtures = new Set<ReturnType<typeof createMemoryRecords>>();
export const plannerStorage = (options: Omit<Parameters<typeof createMemoryRecords>[0], "kinds"> = {}) => {
  const fixture = createMemoryRecords({
    readModels: [
      suggestionModel,
      attemptModel,
      milestoneProgressModel,
      laneModel,
      boardModel,
      ticketOrderModel,
      ticketColumnModel,
      reviewModel,
    ],
    ...options,
    kinds: plannerKinds,
  });
  fixtures.add(fixture);
  return fixture.storage;
};
afterEach(async () => {
  for (const fixture of fixtures) await fixture.close();
  fixtures.clear();
});
