import type { RecordModelField, RecordModelPredicate, RecordReadModelBundle } from "@pstdio/sdk/extensions";

export const commandFields = [
  "logical",
  "title",
  "parentId",
  "archived",
  "statusId",
  "tags",
  "createdAt",
  "updatedAt",
  "dependsOn",
];
// Option IDs may belong to more than one tag. Only a current owner can
// contribute a match, and the membership index counts each ticket once.
const optionId = { get: { parameter: "tagOptions" }, key: { variable: "token" } } as const;
export const selectedOptions: RecordModelField = {
  type: "array",
  role: "projection",
  derive: {
    kind: "expression",
    expression: {
      each: { each: { field: "members" }, as: "token", mode: "filter", where: { op: "isString", args: [optionId] } },
      as: "token",
      mode: "map",
      where: optionId,
    },
  },
};
const filters = {
  archived: { field: "isArchived", op: "eq", type: "boolean" },
  draft: { field: "isDraft", op: "eq", type: "boolean" },
  status: { field: "statusId", op: "eq", type: "string" },
  parents: { field: "parentId", op: "in", type: "strings" },
  options: { field: "options", op: "containsAll", type: "strings" },
} as const;
type Filter = keyof typeof filters;
export const commandPlanName = (args: Record<string, unknown>) =>
  ["list", ...Object.keys(filters).filter((key) => Object.hasOwn(args, key))].join("-");

// Each combination has its own equality prefix. Calls supply parameter values only.
const commandPlan = (keys: Filter[]) => {
  const all: RecordModelPredicate[] = keys.map((parameter) => ({
    field: filters[parameter].field,
    op: filters[parameter].op,
    value: { parameter },
  }));
  const parameters = Object.fromEntries(keys.map((key) => [key, { type: filters[key].type }]));
  return [
    commandPlanName(parameters),
    {
      model: "tickets",
      fields: commandFields,
      parameters,
      where: { all },
      orderBy: [{ field: "position", direction: "asc" }],
      summaries: { count: {} },
    },
  ] as const;
};
const combinations: Filter[][] = [["archived", "draft"], ["archived"]];
for (const key of ["status", "parents", "options"] as const) {
  for (const keys of [...combinations]) if (keys.includes("draft")) combinations.push([...keys, key]);
}
export const ticketCommandPlans: RecordReadModelBundle["plans"] = Object.fromEntries(combinations.map(commandPlan));
