import type {
  CollectionPage,
  RecordModelExpression as Expression,
  KanbanRendererAttributeDescriptor,
  KanbanRendererQueryParams,
  RecordModelSummary,
} from "@pstdio/sdk/extensions";
import { field, literal, op, parameter } from "./board-filter";
import { ticketTagAttributeId } from "./mappers";
import type { StoredTag } from "./types";

export const boardGroupInputs = (
  input: Partial<KanbanRendererQueryParams>,
  tags: StoredTag[],
  attributes: KanbanRendererAttributeDescriptor[],
) => {
  const { settings, page } = input;
  const groups = [settings?.columnGrouping ?? "status", settings?.rowGrouping ?? "none"].flatMap((name) => {
    const attribute = attributes.find((a) => a.id === name && a.groupable);
    if (attribute?.type.kind !== "enum") return [];
    const presentation = page?.presentation?.[name];
    const options = presentation?.options?.length ? presentation.options : attribute.type.options;
    const tag = tags.find((tag) => ticketTagAttributeId(tag) === name);
    return [{ name, tag: tag?.id ?? "", known: Object.fromEntries(options.map(({ value }) => [value, true])) }];
  });
  const [primary, secondary] = groups;
  const empty = primary && page?.presentation?.[primary.name]?.emptyGroup;
  const collapsed = primary ? (page?.collapsedGroups ?? []) : [];
  return {
    primary: primary ?? {},
    secondary: secondary ?? {},
    visibility: {
      hidden: Object.fromEntries(collapsed.filter((key) => key !== empty).map((key) => [key, true])),
      hideEmpty: Boolean(empty && collapsed.includes(empty)),
    },
  };
};

export const groupValue = (input: string) => {
  const spec = (key: string): Expression => ({ get: parameter(input), key });
  const known = (key: Expression) => op("eq", { get: spec("known"), key }, literal(true));
  const choice = op("first", {
    each: { get: field("tags"), key: spec("tag") },
    as: "member",
    mode: "filter",
    where: known({ variable: "member" }),
  });
  const value = op(
    "if",
    op("eq", spec("name"), literal("status")),
    field("statusId"),
    op("if", op("eq", spec("name"), literal("milestone")), field("milestone"), choice),
  );
  return op("if", known(value), value, literal(null));
};
const column = field("primaryGroup");
export const visibleGroup = op(
  "not",
  op(
    "if",
    op("isString", column),
    op("eq", { get: { get: parameter("visibility"), key: "hidden" }, key: column }, literal(true)),
    { get: parameter("visibility"), key: "hideEmpty" },
  ),
);

type GroupInput = ReturnType<typeof boardGroupInputs>;
export const groupSummary = ({ primary, secondary }: GroupInput) => {
  if (!("name" in primary)) return "count";
  if ("name" in secondary) return "nested";
  return primary.name === "status" ? "status" : "primary";
};
export const boardGroups = ({ primary, secondary }: GroupInput, summary: RecordModelSummary) => {
  if (!("name" in primary)) return [];
  const parents = new Map<string | null, CollectionPage["groups"][number]>();
  const children: CollectionPage["groups"] = [];
  for (const { values, count } of summary.groups) {
    const value = typeof values[0] === "string" && Object.hasOwn(primary.known, values[0]) ? values[0] : null;
    const parent = { field: primary.name, value };
    const group = parents.get(value) ?? { ...parent, count: 0 };
    group.count += count;
    parents.set(value, group);
    if ("name" in secondary) children.push({ field: secondary.name, value: values[1] ?? null, count, parent });
  }
  return [...parents.values(), ...children];
};
