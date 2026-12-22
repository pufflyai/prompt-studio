import type {
  RecordModelExpression as Expression,
  RecordModelField,
  RecordReadModelBundle,
  RecordReadModelPlan,
} from "@pstdio/sdk/extensions";
import { field, literal, matchesGroups, op, parameter } from "./board-filter";
import { groupValue, visibleGroup } from "./board-groups";
import { assignment, deadlineId, placements } from "./milestone-progress";
import { reviewLinkProjectionFields } from "./review-link-projections";
import { ticketHasPendingReview } from "./review-query-indexes";
import { singleSelectOptions } from "./ticket-filter-statistics";
import { ticketOrderModel } from "./ticket-order-model";
import { commandFields } from "./ticket-scope";

const string = (expression: Expression): RecordModelField => ({
  type: "string",
  role: "key",
  derive: { kind: "expression", expression },
});
const flag = (expression: Expression): RecordModelField => ({
  type: "boolean",
  derive: { kind: "expression", expression },
});
const date = (field: string, part: "day" | "timestamp"): RecordModelField => ({
  type: "number",
  derive: { kind: "date", field, viewerParameter: "viewer", part },
});
const from = (name: string, key: string): Expression => ({ get: parameter(name), key: field(key) });
const has = (name: string, key: string) => op("eq", from(name, key), literal(true));
const active = op("not", field("isArchived"));
const archived = field("isArchived");
const milestone = op("if", op("and", active, op("isString", field("deadlineId"))), field("deadlineId"), literal(""));
const unfinished = op("and", active, op("not", has("done", "statusId")));
const needsAttention = op(
  "and",
  unfinished,
  op(
    "or",
    op("eq", field("reviewRequests"), literal("requested")),
    field("hasUnfinishedLink"),
    has("blocked", "statusId"),
    op("nonblank", field("blockedReason")),
    has("due", "deadlineId"),
  ),
);
const tickets = ticketOrderModel.models.tickets;
const {
  nativeId,
  importedId,
  logical,
  nativeStatus,
  importedStatus,
  statusId,
  nativeArchived,
  importedArchived,
  archived: archivedField,
  isArchived,
  nativeDependencies,
  importedDependencies,
  dependsOn,
} = tickets.fields;
const links = {
  kinds: tickets.kinds,
  fields: {
    nativeId,
    importedId,
    logical,
    nativeStatus,
    importedStatus,
    statusId,
    nativeArchived,
    importedArchived,
    archived: archivedField,
    isArchived,
    nativeDependencies,
    importedDependencies,
    dependsOn,
    unfinished: flag(unfinished),
  },
};
const computed = {
  hasUnfinishedLink: {
    type: "boolean",
    derive: {
      kind: "condition",
      cases: ["prerequisite", "dependent"].map((relation) => ({
        when: { relation, where: { field: "unfinished", op: "eq" as const, value: true } },
        value: true,
      })),
      otherwise: false,
    },
  },
  singleSelectOptions,
  primaryGroup: string(groupValue("primary")),
  secondaryGroup: string(groupValue("secondary")),
  visible: flag(visibleGroup),
  deadlineId,
  milestone: string(milestone),
  milestoneDate: string(op("if", archived, literal(null), from("dates", "deadlineId"))),
  milestoneState: string(
    op(
      "if",
      op("or", archived, op("missing", from("states", "deadlineId"))),
      literal("unscheduled"),
      from("states", "deadlineId"),
    ),
  ),
  archiveState: string(op("if", archived, literal("archived"), literal("active"))),
  reviewRequests: {
    type: "string",
    role: "key",
    derive: {
      kind: "condition",
      cases: [
        { when: { field: "isArchived", op: "eq", value: true }, value: "" },
        { when: ticketHasPendingReview, value: "requested" },
        { when: { relation: "requests", where: { field: "answered", op: "eq", value: 1 } }, value: "answered" },
      ],
      otherwise: "",
    },
  },
  needsAttention: string(op("if", needsAttention, literal("yes"), literal("no"))),
  createdDay: date("createdAt", "day"),
  updatedDay: date("updatedAt", "day"),
  milestoneDay: date("milestoneDate", "day"),
  created: date("createdAt", "timestamp"),
  updated: date("updatedAt", "timestamp"),
  included: flag(matchesGroups("rules")),
  found: flag(matchesGroups("search")),
  basicFilter: flag(matchesGroups("rules", true)),
  basicSearch: flag(matchesGroups("search", true)),
} as const satisfies Record<string, RecordModelField>;
const groupFields = {
  status: "statusId",
  archived: "archiveState",
  milestone: "milestone",
  milestoneState: "milestoneState",
  needsAttention: "needsAttention",
  reviewRequests: "reviewRequests",
};
const summaries = {
  count: {},
  primary: { groupBy: ["primaryGroup"] },
  nested: { groupBy: ["primaryGroup", "secondaryGroup"] },
  ...Object.fromEntries(Object.entries(groupFields).map(([name, value]) => [name, { groupBy: [value] }])),
};
export const planningFields = ["milestone", "milestoneDate", "milestoneState", "needsAttention", "reviewRequests"];
const fields = [...commandFields, ...planningFields, ...reviewLinkProjectionFields];
const position = { field: "position", direction: "asc" } as const;
const match = (field: string) => ({ field, op: "eq", value: true }) as const;
const base = { model: "tickets", fields, orderBy: [position], summaries } as const;
const plans: Record<string, RecordReadModelPlan> = {};
for (const prefix of [
  "all",
  "filtered",
  "searched",
  "both",
  "basic-filtered",
  "basic-searched",
  "basic-both",
  "numbered",
]) {
  const all = [];
  const inputs = prefix === "numbered" ? { parameters: { ids: { type: "strings" } } as const } : {};
  if (prefix === "numbered") all.push({ field: "logical", op: "in", value: { parameter: "ids" } } as const);
  const basic = prefix.startsWith("basic-");
  if (prefix.endsWith("filtered") || prefix.endsWith("both")) all.push(match(basic ? "basicFilter" : "included"));
  if (prefix.endsWith("searched") || prefix.endsWith("both")) all.push(match(basic ? "basicSearch" : "found"));
  plans[prefix] = { ...base, ...inputs, ...(all.length ? { where: { all } } : {}) };
  for (const [suffix, field] of [
    ["tag", "options"],
    ["single", "singleSelectOptions"],
  ] as const)
    plans[`${prefix}-${suffix}`] = {
      ...base,
      parameters: { ...inputs.parameters, tokens: { type: "strings" } },
      where: { all: [...all, { field, op: "containsAll", value: { parameter: "tokens" } }] },
      summaries: { count: {} },
    };
  for (const visible of [false, true]) {
    const name = visible ? `visible-${prefix}` : prefix;
    const plan = visible
      ? {
          ...base,
          ...inputs,
          where: { all: [...all, { field: "visible", op: "eq", value: true } as const] },
          summaries: { count: {} },
        }
      : plans[prefix];
    if (visible) plans[name] = plan;
    for (const sort of ["created", "updated", "milestoneDay", "title"]) {
      for (const direction of ["asc", "desc"] as const) {
        plans[`${name}-${sort}-${direction}`] = {
          ...plan,
          orderBy: [{ field: sort, direction, ...(sort === "title" ? { localeParameter: "locale" } : {}) }, position],
        };
      }
    }
  }
}
export const boardModel = {
  id: "ticket-board",
  version: 6,
  inputs: {
    ...Object.fromEntries(
      ["viewer", "dates", "states", "done", "blocked", "due", "primary", "secondary", "visibility"].map((key) => [
        key,
        { type: "object", source: "parameter" } as const,
      ]),
    ),
    locale: { type: "string", source: "parameter" },
    singleSelect: { type: "array", source: "parameter" },
    rules: { type: "array", source: "parameter" },
    search: { type: "array", source: "parameter" },
  },
  models: {
    ...ticketOrderModel.models,
    placements,
    links,
    tickets: {
      ...tickets,
      fields: { ...tickets.fields, ...computed },
      relations: {
        ...tickets.relations,
        assignment,
        prerequisite: { model: "links", on: [{ sourceField: "dependsOn", targetField: "logical", op: "contains" }] },
        dependent: { model: "links", on: [{ sourceField: "logical", targetField: "dependsOn", op: "containedBy" }] },
      },
    },
  },
  plans,
} as const satisfies RecordReadModelBundle;
