import type {
  ExtensionStorageApi,
  RecordModelExpression,
  RecordModelField,
  RecordReadModelBundle,
} from "@pstdio/sdk/extensions";

import { reviewModel, ticketHasPendingReview } from "./review-query-indexes";

const choose = (first: string, fallback: RecordModelExpression): RecordModelExpression => ({
  op: "if",
  args: [{ op: "missing", args: [{ field: first }] }, fallback, { field: first }],
});
const derived = (type: RecordModelField["type"], expression: RecordModelExpression): RecordModelField => ({
  type,
  derive: { kind: "expression", expression },
});
const obsoleteProperty = (key: string): RecordModelExpression => ({
  op: "not",
  args: [{ op: "missing", args: [{ get: { variable: "value" }, key }] }],
});
const hasLegacyFields = derived("boolean", {
  op: "or",
  args: [obsoleteProperty("parallelizable"), obsoleteProperty("sortOrder")],
});
const titleField = (base: string[]): RecordModelField => ({
  type: "string",
  path: [...base, "content"],
  derive: { kind: "markdownTitle", fallbackPath: [...base, "title"], empty: "Untitled" },
});
const ticketField = (key: string, type: RecordModelField["type"]) =>
  derived(type, {
    op: "if",
    args: [
      { op: "missing", args: [{ field: "importedId" }] },
      { get: { variable: "value" }, key },
      { get: { get: { variable: "value" }, key: "value" }, key },
    ],
  });
const positionFields = {
  nativeTitle: titleField([]),
  importedTitle: titleField(["value"]),
  title: derived("string", {
    op: "if",
    args: [{ op: "missing", args: [{ field: "importedId" }] }, { field: "nativeTitle" }, { field: "importedTitle" }],
  }),
  parentId: { ...ticketField("parentId", "string"), role: "key" },
  createdAt: ticketField("createdAt", "string"),
  updatedAt: ticketField("updatedAt", "string"),
  dependsOn: ticketField("dependsOn", "array"),
  tags: ticketField("tags", "object"),
  obsolete: hasLegacyFields,
  obsoleteImported: { ...hasLegacyFields, path: ["value"] },

  nativeArchived: { type: "boolean", path: ["archived"] },
  importedArchived: { type: "boolean", path: ["value", "archived"] },
  archived: derived("boolean", choose("nativeArchived", { field: "importedArchived" })),
  nativeStatus: { type: "string", role: "key", path: ["statusId"] },
  importedStatus: { type: "string", role: "key", path: ["value", "statusId"] },
  statusId: { ...derived("string", choose("nativeStatus", { field: "importedStatus" })), role: "key" },
  nativeId: { type: "string", role: "key", path: ["id"] },
  importedId: { type: "string", role: "key", path: ["value", "id"] },
  logical: { ...derived("string", choose("nativeId", { field: "importedId" })), role: "key" },
  nativeOrder: { type: "number", path: ["sortOrder"] },
  importedOrder: { type: "number", path: ["value", "sortOrder"] },
  rank: derived("number", choose("importedOrder", choose("nativeOrder", { literal: 0 }))),
  nativePosition: { type: "string", role: "key", path: ["position"] },
  importedPosition: { type: "string", role: "key", path: ["value", "position"] },
  position: { ...derived("string", choose("nativePosition", { field: "importedPosition" })), role: "key" },
} as const;
const orderPlan = {
  model: "tickets",
  fields: ["logical", "importedId", "position", "nativeOrder", "importedOrder"],
  orderBy: [
    { field: "rank", direction: "asc" },
    { field: "logical", direction: "asc" },
  ],
} as const;
const active = { field: "archived", op: "eq", value: false } as const;
const tail = { ...orderPlan, orderBy: [{ field: "position", direction: "desc" }] } as const;
const moving = { logical: { type: "string" } } as const;
const other = { field: "logical", op: "ne", value: { parameter: "logical" } } as const;
const selected = { field: "logical", op: "in", value: { parameter: "ids" } } as const;
const parameters = { ids: { type: "strings" } } as const;
export const ticketOrderModel = {
  id: "ticket-order",
  version: 1,
  models: {
    ...reviewModel.models,
    tickets: {
      kinds: ["ticket", "tickets"],
      fields: positionFields,
      relations: { requests: { model: "requests", on: [{ sourceField: "logical", targetField: "ticketId" }] } },
    },
  },
  plans: {
    ordered: orderPlan,
    attention: { ...orderPlan, where: ticketHasPendingReview, summaries: { total: {} } },
    active: { ...tail, where: active },
    except: { ...tail, parameters: moving, where: { all: [active, other] } },
    previous: {
      ...tail,
      parameters: { ...moving, before: { type: "string" } },
      where: { all: [active, other, { field: "position", op: "lt", value: { parameter: "before" } }] },
    },
    selected: {
      ...orderPlan,
      parameters,
      where: selected,
      fields: [
        "logical",
        "title",
        "parentId",
        "archived",
        "statusId",
        "createdAt",
        "updatedAt",
        "tags",
        "dependsOn",
        "importedId",
      ],
    },
    activeIds: { ...orderPlan, parameters, where: { all: [selected, { field: "archived", op: "ne", value: true }] } },
    archivedIds: { ...orderPlan, parameters, where: { all: [selected, { field: "archived", op: "eq", value: true }] } },
    statuses: {
      ...orderPlan,
      parameters: { ...parameters, after: { type: "string" } },
      where: {
        all: [
          { field: "statusId", op: "in", value: { parameter: "ids" } },
          { field: "logical", op: "gt", value: { parameter: "after" } },
        ],
      },
      orderBy: [{ field: "logical", direction: "asc" }],
    },

    obsolete: {
      ...orderPlan,
      orderBy: [],
      where: {
        any: [
          {
            all: [
              { field: "nativeId", op: "notEmpty" },
              { field: "obsolete", op: "eq", value: true },
            ],
          },
          {
            all: [
              { field: "importedId", op: "notEmpty" },
              { field: "obsoleteImported", op: "eq", value: true },
            ],
          },
        ],
      },
    },
    unpositioned: { ...orderPlan, where: { field: "position", op: "empty" } },
    last: {
      ...orderPlan,
      where: { field: "position", op: "notEmpty" },
      orderBy: [{ field: "position", direction: "desc" }],
    },
  },
} as const satisfies RecordReadModelBundle;

export const ticketOrderPage = async (
  storage: ExtensionStorageApi,
  plan: keyof typeof ticketOrderModel.plans,
  offset = 0,
  limit = 100,
  args?: Record<string, string | string[]>,
) => {
  const models = storage.records.readModels;
  const prepared = await models.prepare({ bundle: ticketOrderModel.id });
  try {
    const { selection } = await models.select({ binding: prepared.binding, plan, args });
    return await models.project({ selection, offset, limit });
  } finally {
    await prepared.close();
  }
};
