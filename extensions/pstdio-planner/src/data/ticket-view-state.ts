import type {
  ExtensionStorageApi,
  JsonValue,
  StorageExpression,
  StoragePredicate,
  StorageRecordQuery,
} from "@pstdio/sdk/extensions";
import { addDays } from "../milestones/days";
import { storedMilestones } from "../milestones/store";
import { answeredReviewRequest, ticketHasPendingReview } from "./review-query-indexes";
import { independentBlocker } from "./ticket-independent-blocker";
import type { WorkflowStatusSelections } from "./workflow-statuses";

export const activeTicket: StoragePredicate = { field: "archived", op: "ne", value: true };
export const activeMilestoneValue = (values: Record<string, JsonValue>, fallback: JsonValue): StorageExpression => {
  if (!Object.keys(values).length) return { literal: fallback };
  return {
    op: "if",
    args: [
      {
        op: "or",
        args: [
          { op: "eq", args: [{ field: "archived" }, { literal: true }] },
          { op: "missing", args: [{ get: { literal: values }, key: { field: "deadlineId" } }] },
        ],
      },
      { literal: fallback },
      { get: { literal: values }, key: { field: "deadlineId" } },
    ],
  };
};

export const ticketViewState = async (storage: ExtensionStorageApi, workflow: WorkflowStatusSelections) => {
  const metadata = await storedMilestones(storage);
  const done: StoragePredicate = { field: "statusId", op: "in", value: workflow.completedStatusIds };
  const unfinished: StoragePredicate = { all: [activeTicket, { not: done }] };
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const progress = metadata.deadlines.length
    ? await storage.records.aggregate({
        index: "ticket-view",
        where: activeTicket,
        groupBy: "deadlineId",
        groupLimit: 500,
        computed: { completedMilestoneTicket: { type: "number", cases: [{ when: done, value: 1 }], otherwise: 0 } },
        metrics: { done: { operation: "sum", field: "completedMilestoneTicket" } },
      })
    : undefined;
  const counts = new Map(progress?.groups.map(({ value, count }) => [String(value), count]));
  const doneCounts = new Map(progress?.groups.map(({ value, metrics }) => [String(value), metrics?.done ?? 0]));
  const dates = Object.fromEntries(metadata.deadlines.map((deadline) => [deadline.id, deadline.date]));
  const states = Object.fromEntries(
    metadata.deadlines.map((deadline) => {
      const total = counts.get(deadline.id) ?? 0;
      let state = "open";
      if (total > 0 && doneCounts.get(deadline.id) === total)
        state = deadline.date < today ? "completed-past" : "complete";
      return [deadline.id, state];
    }),
  );
  const relatedUnfinished = (reverse = false): StoragePredicate => ({
    exists: {
      index: "ticket-view",
      on: [
        {
          sourceField: reverse ? "id" : "dependsOn",
          relatedField: reverse ? "dependsOn" : "id",
          ...(reverse ? { op: "containedBy" as const } : { op: "contains" as const }),
        },
      ],
      where: unfinished,
    },
  });
  const hasAnswered: StoragePredicate = {
    exists: {
      index: "review-request-state",
      on: [{ sourceField: "id", relatedField: "ticketId" }],
      where: answeredReviewRequest,
    },
  };
  const computed: NonNullable<StorageRecordQuery["computed"]> = {
    archiveState: {
      type: "string",
      cases: [{ when: { field: "archived", op: "eq", value: true }, value: "archived" }],
      otherwise: "active",
    },
    milestone: {
      type: "string",
      expression: {
        op: "if",
        args: [
          {
            op: "and",
            args: [
              { op: "not", args: [{ field: "archived" }] },
              { op: "isString", args: [{ field: "deadlineId" }] },
            ],
          },
          { field: "deadlineId" },
          { literal: "" },
        ],
      },
    },
    milestoneState: { type: "string", expression: activeMilestoneValue(states, "unscheduled") },
    needsAttention: {
      type: "string",
      cases: [
        {
          when: {
            all: [
              unfinished,
              {
                any: [
                  ticketHasPendingReview,
                  relatedUnfinished(),
                  relatedUnfinished(true),
                  { field: "statusId", op: "in", value: workflow.blockedStatusIds },
                  independentBlocker,
                  {
                    field: "deadlineId",
                    op: "in",
                    value: metadata.deadlines.filter(({ date }) => date <= addDays(today, 7)).map(({ id }) => id),
                  },
                ],
              },
            ],
          },
          value: "yes",
        },
      ],
      otherwise: "no",
    },
    reviewRequests: {
      type: "string",
      cases: [
        { when: { all: [activeTicket, ticketHasPendingReview] }, value: "requested" },
        { when: { all: [activeTicket, hasAnswered] }, value: "answered" },
      ],
      otherwise: "",
    },
  };
  computed.milestoneDate = { type: "string", expression: activeMilestoneValue(dates, null) };
  return { computed, metadata, today };
};
