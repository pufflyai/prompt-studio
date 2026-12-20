import type {
  ExtensionStorageApi,
  RecordModelExpression,
  RecordModelField,
  RecordReadModelBundle,
} from "@pstdio/sdk/extensions";
import { navigationPlans } from "./navigation-plans";
import { reviewLinkProjectionFields, reviewLinkProjections } from "./review-link-projections";
import { reviewModel, ticketHasPendingReview } from "./review-query-indexes";
import { selectedOptions, ticketCommandPlans } from "./ticket-scope";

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
  nativeDependencies: {
    type: "array",
    path: ["dependsOn"],
    derive: { kind: "stringList", trim: true, exclude: ["[]"] },
  },
  importedDependencies: {
    type: "array",
    path: ["value", "dependsOn"],
    derive: { kind: "stringList", trim: true, exclude: ["[]"] },
  },
  dependsOn: derived("array", {
    op: "if",
    args: [
      { op: "missing", args: [{ field: "importedId" }] },
      { field: "nativeDependencies" },
      { field: "importedDependencies" },
    ],
  }),
  nativeTags: { type: "object", path: ["tags"], derive: { kind: "selections", selectionPath: ["tagSelections"] } },
  importedTags: {
    type: "object",
    path: ["value", "tags"],
    derive: { kind: "selections", selectionPath: ["value", "tagSelections"] },
  },
  tags: derived("object", {
    op: "if",
    args: [{ op: "missing", args: [{ field: "importedId" }] }, { field: "nativeTags" }, { field: "importedTags" }],
  }),
  nativeOptions: {
    type: "array",
    path: ["tags"],
    derive: { kind: "selections", selectionPath: ["tagSelections"], mode: "members" },
  },
  importedOptions: {
    type: "array",
    path: ["value", "tags"],
    derive: { kind: "selections", selectionPath: ["value", "tagSelections"], mode: "members" },
  },
  options: derived("array", {
    op: "if",
    args: [
      { op: "missing", args: [{ field: "importedId" }] },
      { field: "nativeOptions" },
      { field: "importedOptions" },
    ],
  }),
  reviewLinks: ticketField("reviewLinks", "array"),
  ...reviewLinkProjections,
  blockedReason: ticketField("blockedReason", "string"),
  blockerCandidate: derived("boolean", {
    op: "textContains",
    args: [{ field: "blockedReason" }, { literal: "Complete " }],
  }),
  draft: ticketField("draft", "boolean"),
  isDraft: derived("boolean", { op: "eq", args: [{ field: "draft" }, { literal: true }] }),
  isArchived: derived("boolean", { op: "eq", args: [{ field: "archived" }, { literal: true }] }),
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
const column = { field: "statusId", op: "eq", value: { parameter: "column" } } as const;
const columnPlan = {
  model: "tickets",
  fields: ["logical", "importedId"],
  orderBy: [{ field: "logical", direction: "asc" }],
} as const;
// Bulk actions need only identity and status. Preparing titles here would open every document
// in the project before the first column can be archived.
const {
  nativeId,
  importedId,
  logical,
  nativeStatus,
  importedStatus,
  statusId,
  nativeArchived,
  importedArchived,
  archived,
} = positionFields;
export const ticketColumnModel = {
  id: "ticket-column",
  version: 1,
  models: {
    tickets: {
      kinds: ["ticket", "tickets"],
      fields: {
        nativeOrder: positionFields.nativeOrder,
        importedOrder: positionFields.importedOrder,
        rank: positionFields.rank,
        nativePosition: positionFields.nativePosition,
        importedPosition: positionFields.importedPosition,
        position: positionFields.position,
        nativeId,
        importedId,
        logical,
        nativeStatus,
        importedStatus,
        statusId,
        nativeArchived,
        importedArchived,
        archived,
      },
    },
  },
  plans: {
    ordered: orderPlan,
    active: { ...tail, where: active },
    unpositioned: { ...orderPlan, where: { field: "position", op: "empty" } },
    last: {
      ...orderPlan,
      where: { field: "position", op: "notEmpty" },
      orderBy: [{ field: "position", direction: "desc" }],
    },
    column: {
      ...columnPlan,
      parameters: { column: { type: "string" }, after: { type: "string" } },
      where: { all: [active, column, { field: "logical", op: "gt", value: { parameter: "after" } }] },
    },
    columnIds: {
      ...columnPlan,
      parameters: { column: { type: "string" }, ...parameters },
      where: { all: [active, column, selected] },
    },
  },
} as const satisfies RecordReadModelBundle;

// Navigation needs the number and order indexes across the project. Read the
// title and other display fields only for the rows the user is opening.
const projection = (field: RecordModelField) => ({ ...field, role: "projection" as const });
export const navigationModel = {
  id: "ticket-navigation",
  version: 2,
  inputs: { tagOptions: { type: "object", source: "parameter", optional: true } },
  models: {
    tickets: {
      kinds: ["ticket", "tickets"],
      fields: {
        ...ticketColumnModel.models.tickets.fields,
        parentId: positionFields.parentId,
        isArchived: positionFields.isArchived,
        nativeTitle: projection(positionFields.nativeTitle),
        importedTitle: projection(positionFields.importedTitle),
        title: projection(positionFields.title),
        nativeDependencies: projection(positionFields.nativeDependencies),
        importedDependencies: projection(positionFields.importedDependencies),
        dependsOn: projection(positionFields.dependsOn),
        createdAt: projection(positionFields.createdAt),
        updatedAt: projection(positionFields.updatedAt),
        nativeTags: projection(positionFields.nativeTags),
        importedTags: projection(positionFields.importedTags),
        tags: projection(positionFields.tags),
        draft: positionFields.draft,
        isDraft: positionFields.isDraft,
        nativeOptions: projection(positionFields.nativeOptions),
        importedOptions: projection(positionFields.importedOptions),
        members: projection(positionFields.options),
        options: selectedOptions,
      },
    },
  },
  plans: {
    ...navigationPlans,
    ...ticketCommandPlans,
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
  },
} as const satisfies RecordReadModelBundle;
const boundary = { field: "logical", op: "gt", value: { parameter: "after" } } as const;
const keyPlan = { ...columnPlan, parameters: { after: { type: "string" } }, where: boundary } as const;
export const ticketOrderModel = {
  id: "ticket-order",
  version: 2,
  models: {
    ...reviewModel.models,
    tickets: {
      kinds: ["ticket", "tickets"],
      fields: positionFields,
      relations: { requests: { model: "requests", on: [{ sourceField: "logical", targetField: "ticketId" }] } },
    },
  },
  plans: {
    allKeys: keyPlan,
    activeKeys: { ...keyPlan, where: { all: [active, boundary] } },
    blockerKeys: { ...keyPlan, where: { all: [{ field: "blockerCandidate", op: "eq", value: true }, boundary] } },
    tagKeys: {
      ...keyPlan,
      parameters: { ...keyPlan.parameters, keys: { type: "strings" } },
      where: { all: [{ field: "options", op: "overlaps", value: { parameter: "keys" } }, boundary] },
    },
    dependencies: {
      ...columnPlan,
      parameters,
      where: selected,
      fields: [
        "logical",
        "importedId",
        "statusId",
        "dependsOn",
        "updatedAt",
        "blockedReason",
        ...reviewLinkProjectionFields,
      ],
    },
    attention: { ...orderPlan, where: ticketHasPendingReview, summaries: { total: {} } },

    except: { ...tail, parameters: moving, where: { all: [active, other] } },
    previous: {
      ...tail,
      parameters: { ...moving, before: { type: "string" } },
      where: { all: [active, other, { field: "position", op: "lt", value: { parameter: "before" } }] },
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
  },
} as const satisfies RecordReadModelBundle;

export const ticketOrderPage = async (
  storage: ExtensionStorageApi,
  plan: keyof typeof ticketOrderModel.plans | keyof typeof ticketColumnModel.plans | "selected",
  offset = 0,
  limit = 100,
  args?: Record<string, string | string[]>,
) => {
  const models = storage.records.readModels;
  const source = Object.hasOwn(ticketColumnModel.plans, plan) ? ticketColumnModel : ticketOrderModel;
  const prepared = await models.prepare({ bundle: plan === "selected" ? navigationModel.id : source.id });
  try {
    const { selection } = await models.select({ binding: prepared.binding, plan, args });
    return await models.project({ selection, offset, limit });
  } finally {
    await prepared.close();
  }
};
