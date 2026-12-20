import type {
  RecordModelExpression as Expression,
  RecordModelPredicate,
  RecordReadModelBundle,
  RecordReadModelPlan,
} from "@pstdio/sdk/extensions";
import { field, literal, op, parameter } from "./board-filter";
import { ticketColumnModel, ticketOrderModel } from "./ticket-order-model";

const flag = (expression: Expression) => ({ type: "boolean", derive: { kind: "expression", expression } }) as const;
const setting = (key: string): Expression => ({ get: parameter("scope"), key });
const selected: Expression = {
  each: { get: field("tags"), key: setting("tag") },
  as: "option",
  mode: "filter",
  where: op("eq", { get: setting("known"), key: { variable: "option" } }, literal(true)),
};
const tagMatch = flag(
  op(
    "and",
    setting("valid"),
    op("if", setting("single"), op("eq", op("first", selected), setting("option")), {
      each: selected,
      as: "id",
      mode: "some",
      where: op("eq", { variable: "id" }, setting("option")),
    }),
  ),
);
const state = (key: string, name: string) =>
  op("or", op("eq", setting(key), literal("all")), op("eq", setting(key), field(name)));
const source = ticketOrderModel.models.tickets;
const {
  draft,
  isDraft,
  isArchived,
  parentId,
  nativeTags,
  importedTags,
  tags,
  nativeTitle,
  importedTitle,
  title,
  createdAt,
  updatedAt,
} = source.fields;
const common = {
  ...ticketColumnModel.models.tickets.fields,
  draft,
  isDraft,
  isArchived,
  parentId,
  visible: flag(op("and", state("draft", "isDraft"), state("archived", "isArchived"))),
};
const accepted = flag(
  op(
    "or",
    setting("allColumns"),
    op("eq", { get: setting("columns"), key: field("statusId") }, literal(true)),
    op("and", setting("unknown"), op("not", { get: setting("statuses"), key: field("statusId") })),
  ),
);
const yes = (field: string): RecordModelPredicate => ({ field, op: "eq", value: true });
const id = { field: "logical", op: "eq", value: { parameter: "id" } } as const;
const parameters = { id: { type: "string" } } as const;
const position = { field: "position", direction: "asc" } as const;
const plans: Record<string, RecordReadModelPlan> = {
  children: {
    model: "tickets",
    fields: ["logical"],
    orderBy: [position],
    parameters,
    where: {
      all: [
        yes("visible"),
        { field: "parentId", op: "eq", value: { parameter: "id" } },
        { field: "tagMatch", op: "eq", value: false },
      ],
    },
    summaries: { count: {} },
  },
};
for (const lane of ["parents", "tagged"]) {
  const matches: RecordModelPredicate =
    lane === "parents" ? { relation: "children", where: yes("visible") } : yes("tagMatch");
  const all = [yes("visible"), yes("accepted"), matches];
  const plan = {
    model: "tickets",
    fields: ["logical", "title", "statusId", "tags"],
    orderBy: [position],
    where: { all },
  };
  plans[lane] = plan;
  plans[`${lane}-row`] = { ...plan, parameters, where: { all: [...all, id] } };
  for (const sort of ["title", "created", "updated"]) {
    for (const direction of ["asc", "desc"] as const) {
      plans[`${lane}-${sort}-${direction}`] = {
        ...plan,
        orderBy: [{ field: sort, direction, ...(sort === "title" ? { localeParameter: "locale" } : {}) }, position],
      };
    }
  }
}
const date = (field: string) =>
  ({ type: "number", derive: { kind: "date", field, viewerParameter: "viewer", part: "timestamp" } }) as const;
export const laneModel = {
  id: "ticket-lanes",
  version: 1,
  inputs: {
    scope: { type: "object", source: "parameter" },
    viewer: { type: "object", source: "parameter" },
    locale: { type: "string", source: "parameter" },
  },
  models: {
    children: { kinds: source.kinds, fields: common },
    tickets: {
      kinds: source.kinds,
      fields: {
        ...common,
        nativeTags,
        importedTags,
        tags,
        nativeTitle,
        importedTitle,
        title,
        tagMatch,
        accepted,
        createdAt,
        updatedAt,
        created: date("createdAt"),
        updated: date("updatedAt"),
      },
      relations: { children: { model: "children", on: [{ sourceField: "logical", targetField: "parentId" }] } },
    },
  },
  plans,
} as const satisfies RecordReadModelBundle;
