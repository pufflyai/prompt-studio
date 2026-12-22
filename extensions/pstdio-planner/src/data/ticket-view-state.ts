import type {
  ExtensionStorageApi,
  JsonValue,
  StorageExpression,
  StoragePredicate,
  StorageRecordQuery,
} from "@pstdio/sdk/extensions";
import { addDays } from "../milestones/days";
import { previewMilestones } from "../milestones/store";
import { answeredReviewRequest, ticketHasPendingReview } from "./review-query-indexes";
import { independentBlocker } from "./ticket-independent-blocker";
import type { WorkflowStatusSelections } from "./workflow-statuses";

export const activeTicket: StoragePredicate = { field: "archived", op: "ne", value: true };
export const activeMilestoneValue = (
  values: Record<string, JsonValue>,
  fallback: JsonValue,
  deadline: StorageExpression,
): StorageExpression => {
  if (!Object.keys(values).length) return { literal: fallback };
  return {
    op: "if",
    args: [
      {
        op: "or",
        args: [
          { op: "eq", args: [{ field: "archived" }, { literal: true }] },
          { op: "missing", args: [{ get: { literal: values }, key: deadline }] },
        ],
      },
      { literal: fallback },
      { get: { literal: values }, key: deadline },
    ],
  };
};

export const ticketViewState = async (storage: ExtensionStorageApi, workflow: WorkflowStatusSelections) => {
  const { metadata, assignments } = await previewMilestones(storage);
  const deadline: StorageExpression = assignments
    ? { get: { literal: assignments }, key: { field: "id" } }
    : { field: "deadlineId" };
  const done: StoragePredicate = { field: "statusId", op: "in", value: workflow.completedStatusIds };
  const unfinished: StoragePredicate = { all: [activeTicket, { not: done }] };
  const today = new Intl.DateTimeFormat("en-CA").format(new Date());
  const progress = metadata.deadlines.length
    ? await storage.records.aggregate({
        index: "ticket-view",
        where: activeTicket,
        groupBy: assignments ? "planDeadlineId" : "deadlineId",
        groupLimit: 500,
        computed: {
          ...(assignments ? { planDeadlineId: { type: "string", expression: deadline } } : {}),
          completedMilestoneTicket: { type: "number", cases: [{ when: done, value: 1 }], otherwise: 0 },
        },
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
  const due = new Set(metadata.deadlines.filter(({ date }) => date <= addDays(today, 7)).map(({ id }) => id));
  const dueSoon: StoragePredicate = assignments
    ? { field: "id", op: "in", value: Object.keys(assignments).filter((id) => due.has(assignments[id] ?? "")) }
    : { field: "deadlineId", op: "in", value: [...due] };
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
              { op: "isString", args: [deadline] },
            ],
          },
          deadline,
          { literal: "" },
        ],
      },
    },
    milestoneState: { type: "string", expression: activeMilestoneValue(states, "unscheduled", deadline) },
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
                  dueSoon,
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
  computed.milestoneDate = { type: "string", expression: activeMilestoneValue(dates, null, deadline) };
  return { computed, metadata, today, deadline };
};
