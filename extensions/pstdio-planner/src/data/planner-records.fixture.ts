import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import { attemptModel } from "./attempt-model";
import { boardModel } from "./board-model";
import { milestoneProgressModel } from "./milestone-progress";
import { plannerKinds } from "./planner-kinds";
import { reviewModel } from "./review-query-indexes";
import { laneModel } from "./ticket-lane-model";
import { navigationModel, ticketColumnModel, ticketOrderModel } from "./ticket-order-model";
import { suggestionModel } from "./ticket-suggestions";

export const plannerSchema = {
  readModels: [
    suggestionModel,
    attemptModel,
    milestoneProgressModel,
    laneModel,
    boardModel,
    ticketOrderModel,
    ticketColumnModel,
    navigationModel,
    reviewModel,
  ],
  kinds: plannerKinds,
};
export const plannerRecords = (options: Omit<Parameters<typeof createMemoryRecords>[0], "kinds"> = {}) => {
  return createMemoryRecords({
    ...plannerSchema,
    ...options,
  });
};
