import type {
  DataTableRendererQueryParams,
  RecordModelExpression as Expression,
  ExtensionContextBase,
  JsonObject,
  KanbanRendererQueryParams,
  RecordModelCursor,
  RecordModelReadAt,
  RecordReadModelBundle,
  RecordReadModelPlan,
  ViewFilterGroup,
} from "@pstdio/sdk/extensions";

const fields = {
  title: { path: ["title"], type: "string", role: "key" },
  rank: { path: ["rank"], type: "number" },
  status: { path: ["status"], type: "string", role: "key" },
  owner: { path: ["owner"], type: "string", role: "key" },
} as const;

const op = (op: Extract<Expression, { op: string }>["op"], ...args: Expression[]): Expression => ({ op, args });
const entry = (key: string): Expression => ({ get: { variable: "rule" }, key });
const column = Object.keys(fields).reduce<Expression>(
  (fallback, field) => op("if", op("eq", entry("field"), { literal: field }), { field }, fallback),
  { literal: null },
);
const value = entry("value");
const empty = op("or", op("missing", column), op("eq", column, { literal: "" }));
const inValues = (each: Expression, element: Expression): Expression => ({
  each,
  as: "candidate",
  mode: "some",
  where: op("eq", { variable: "candidate" }, element),
});
const comparison = Object.entries({
  eq: op("eq", column, value),
  text: op("equalsIgnoreCase", column, value),
  contains: op("textContains", column, value),
  gt: op("gt", column, value),
  lt: op("lt", column, value),
  in: inValues(value, column),
  empty,
}).reduce<Expression>((rest, [key, test]) => op("if", op("eq", entry("op"), { literal: key }), test, rest), {
  literal: false,
});
// Advanced groups combine with AND. A conjunction becomes singleton groups,
// so the host evaluates one bounded expression for every filter shape.
const matches: Expression = {
  each: { parameter: "filters" },
  as: "group",
  mode: "every",
  where: {
    each: { variable: "group" },
    as: "rule",
    mode: "some",
    where: op("eq", entry("accept"), comparison),
  },
};

const filters = (input: ViewFilterGroup) =>
  [input, ...(input.groups ?? [])].flatMap(({ rules, conjunction }) => {
    const checks = rules.flatMap<JsonObject>(({ attributeId: field, condition, value }) => {
      if (!Object.hasOwn(fields, field)) throw new Error(`Unknown fixture field: ${field}`);
      const text = field !== "rank";
      const negate = ["is-not", "does-not-contain", "is-none-of", "is-not-empty", "gte", "lte"].includes(condition);
      const check = (op: string): JsonObject => ({ field, op, accept: !negate, value: value ?? null });
      switch (condition) {
        case "is":
        case "is-not":
          return text && !value ? [] : [check(text ? "text" : "eq")];
        case "contains":
        case "does-not-contain":
          return value ? [check("contains")] : [];
        case "gt":
        case "lte":
          return [check("gt")];
        case "lt":
        case "gte":
          return [check("lt")];
        case "is-any-of":
        case "is-none-of":
          return [check("in")];
        case "is-empty":
        case "is-not-empty":
          return [check("empty")];
        default:
          throw new Error(`Unsupported fixture condition: ${condition}`);
      }
    });
    return conjunction === "or" && checks.length ? [checks] : checks.map((rule) => [rule]);
  });

const select = (orderBy: RecordReadModelPlan["orderBy"], field: string): RecordReadModelPlan => ({
  model: "rows",
  fields: Object.keys(fields),
  orderBy,
  where: { field, op: "eq", value: true },
  summaries: { count: {}, statuses: { groupBy: ["status"] } },
});
const searched = op(
  "and",
  { field: "matches" },
  op(
    "or",
    op("eq", { parameter: "needle" }, { literal: "" }),
    ...Object.keys(fields).map((field) =>
      op(
        "and",
        inValues({ parameter: "searchFields" }, { literal: field }),
        op("textContains", { field: field === "rank" ? "rankText" : field }, { parameter: "needle" }),
      ),
    ),
  ),
);
const visible = op("and", { field: "searched" }, op("not", inValues({ parameter: "collapsed" }, { field: "status" })));
const flag = (expression: Expression) => ({ type: "boolean", derive: { kind: "expression", expression } }) as const;
const plans: Record<string, RecordReadModelPlan> = {};
const status = { field: "status", direction: "asc" } as const;
for (const field of ["rank", "title", "status"]) {
  for (const direction of ["asc", "desc"] as const) {
    const order = { field, direction };
    plans[`${field}-${direction}`] = select([order], "visible");
    plans[`group-${field}-${direction}`] = select(field === "status" ? [order] : [status, order], "visible");
  }
}
export const pagedRows: RecordReadModelBundle = {
  id: "paged-rows",
  version: 1,
  inputs: {
    filters: { type: "array", source: "parameter" },
    searchFields: { type: "array", source: "parameter" },
    needle: { type: "string", source: "parameter" },
    collapsed: { type: "array", source: "parameter" },
  },
  models: {
    rows: {
      kinds: ["row"],
      fields: {
        ...fields,
        rankText: { type: "string", role: "key", path: ["rank"], derive: { kind: "string" } },
        matches: flag(matches),
        searched: flag(searched),
        visible: flag(visible),
      },
    },
  },
  plans: { ...plans, total: select([status], "matches"), groups: select([status], "searched") },
};

export const queryFixturePage = async (
  ctx: Pick<ExtensionContextBase, "storage">,
  input: DataTableRendererQueryParams | KanbanRendererQueryParams,
) => {
  const request = input.page;
  if (!request) throw new Error("This fixture requires the bounded page contract");
  const settings = input.settings;
  const grouped = "grouping" in settings && settings.grouping === "status";
  const sort = input.sorts[0] ?? { attributeId: "rank", direction: "asc" };
  const plan = `${(grouped ? "group-" : "") + sort.attributeId}-${sort.direction}`;
  const searchFields =
    "hiddenColumns" in settings
      ? ["title", "rank", "status"].filter((f) => !settings.hiddenColumns.includes(f))
      : ["title", ...settings.displayProperties].filter((f) => Object.hasOwn(fields, f));
  const models = ctx.storage.records.readModels;

  const prepared = await models.prepare({
    bundle: pagedRows.id,
    parameters: {
      filters: filters(input.filter),
      needle: request.search.trim(),
      searchFields,
      collapsed: grouped ? (request.collapsedGroups ?? []) : [],
    },
  });
  try {
    const { binding } = prepared;
    const { selection, at } = await models.select({
      binding,
      plan,
      at: request.revision as RecordModelReadAt | undefined,
    });
    const summary = async (plan: string, summary: string) => {
      const selected = await models.select({ binding, plan, at });
      return models.summarize({ selection: selected.selection, summary });
    };
    const [page, total, filtered, groups] = await Promise.all([
      models.project({
        selection,
        fields: request.fields.filter((f) => Object.hasOwn(fields, f)),
        limit: request.limit,
        ...(request.cursor ? { after: request.cursor as RecordModelCursor } : { offset: request.offset }),
      }),
      summary("total", "count"),
      models.summarize({ selection, summary: "count" }),
      summary("groups", "statuses"),
    ]);
    return {
      records: page.rows,
      page: {
        revision: at,
        cursor: page.after ?? null,
        total: total.count,
        filteredTotal: filtered.count,
        groups: groups.groups.map((group) => ({ field: "status", value: String(group.values[0]), count: group.count })),
      },
    };
  } finally {
    await prepared.close();
  }
};
