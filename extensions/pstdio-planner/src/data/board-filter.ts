import type {
  RecordModelExpression as Expression,
  JsonObject,
  KanbanRendererAttributeDescriptor,
  KanbanRendererQueryParams,
  ViewFilterRule,
} from "@pstdio/sdk/extensions";
import { addDays } from "../milestones/days";
import { ticketTagAttributeId } from "./mappers";
import { isSingleSelectTicketTag } from "./ticket-tags";
import type { StoredTag } from "./types";

export const op = (op: Extract<Expression, { op: string }>["op"], ...args: Expression[]): Expression => ({ op, args });
export const field = (field: string): Expression => ({ field });
export const parameter = (parameter: string): Expression => ({ parameter });
export const literal = (literal: string | boolean | number | null): Expression => ({ literal });
const entry = (key: string): Expression => ({ get: { variable: "rule" }, key });
const name = entry("field");
const value = entry("value");
const textFields = ["title", "parentId", "milestoneDate", "createdAt", "updatedAt"];
const enumFields = ["statusId", "archiveState", "milestone", "milestoneState", "needsAttention", "reviewRequests"];
const dateFields = ["createdDay", "updatedDay", "milestoneDay"];
const mapped = (names: string[], fallback: Expression) =>
  names.reduce((rest, key) => op("if", op("eq", name, literal(key)), field(key), rest), fallback);
const selected: Expression = {
  each: { get: field("tags"), key: entry("tag") },
  as: "candidate",
  mode: "filter",
  where: op("eq", { get: entry("known"), key: { variable: "candidate" } }, literal(true)),
};
const property = op(
  "if",
  op("eq", name, literal("tag")),
  selected,
  mapped(enumFields, mapped(textFields, literal(null))),
);
const condition = (key: string) => op("eq", entry("op"), literal(key));
const date = mapped(dateFields, literal(null));
const text = mapped(textFields, literal(null));
const option = mapped(enumFields, literal(null));
const selectedMatches: Expression = {
  each: { get: field("tags"), key: entry("tag") },
  as: "choice",
  mode: "filter",
  where: op("eq", { get: value, key: { variable: "choice" } }, literal(true)),
};
const count = op("length", selectedMatches);
const compare = op(
  "or",
  op("and", condition("empty"), op("not", op("gt", op("length", property), literal(0)))),
  op("and", condition("contains"), op("textContains", text, value)),
  op("and", condition("is"), op("equalsIgnoreCase", text, value)),
  op("and", condition("in"), op("eq", { get: value, key: option }, literal(true))),
  op("and", condition("single"), op("eq", { get: value, key: op("first", selected) }, literal(true))),
  op("and", condition("some"), op("gt", count, literal(0))),
  op("and", condition("every"), op("eq", count, entry("count"))),
  op("and", op("or", condition("day"), op("eq", entry("inclusive"), literal(true))), op("eq", date, value)),
  op("and", condition("gt"), op("gt", date, value)),
  op("and", condition("lt"), op("lt", date, value)),
);
const group: Expression = { variable: "group" };
const any: Expression = { get: group, key: "any" };
// An AND group fails on the first false rule. An OR group succeeds on the first true one.
export const matchesGroups = (key: string): Expression => ({
  each: parameter(key),
  as: "group",
  mode: "every",
  where: op("eq", any, {
    each: { get: group, key: "rules" },
    as: "rule",
    mode: "some",
    where: op("eq", any, op("eq", compare, entry("positive"))),
  }),
});
const fields: Record<string, string> = {
  archived: "archiveState",
  status: "statusId",
  created: "createdAt",
  updated: "updatedAt",
  parent: "parentId",
};
const days: Record<string, string> = { created: "createdDay", updated: "updatedDay", milestoneDate: "milestoneDay" };
const dateNumber = (value: string, today: string) => {
  const relative = /^today([+-]\d+)?$/.exec(value);
  const date = relative ? addDays(today, Number(relative[1] ?? 0)) : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Invalid board date");
  return Number(date.replaceAll("-", ""));
};
const optionRule = (values: string[], condition: string, tag?: StoredTag) => {
  let op = "in";
  if (tag) op = condition === "has-all-of" ? "every" : "some";
  if (tag && isSingleSelectTicketTag(tag)) op = "single";
  return {
    op,
    value: Object.fromEntries(values.map((v) => [v, true])),
    count: new Set(values).size,
    positive: !condition.includes("none"),
  };
};
const dayComparison = (condition: string) => {
  if (condition === "is") return "day";
  return condition === "is-before" || condition === "is-on-or-before" ? "lt" : "gt";
};
const ruleInput = (
  rule: ViewFilterRule,
  tags: Map<string, StoredTag>,
  today: string,
  search = false,
): JsonObject | undefined => {
  const { attributeId: id, condition, value } = rule;
  if (Array.isArray(value) && value.length === 0) return;
  const tag = tags.get(id);
  const name = tag ? "tag" : (fields[id] ?? id);
  const base = {
    field: name,
    tag: tag?.id ?? "",
    positive: true,
    known: Object.fromEntries((tag?.options ?? []).map((option) => [option.id, true])),
  };
  if (condition === "is-empty" || condition === "is-not-empty")
    return { ...base, op: "empty", positive: condition === "is-empty" };
  if (Array.isArray(value)) return { ...base, ...optionRule(value, condition, tag) };
  if (typeof value !== "string" || !value.trim()) return;
  if (!search && days[id]) {
    return {
      ...base,
      field: days[id],
      kind: "date",
      value: dateNumber(value, today),
      op: dayComparison(condition),
      inclusive: condition.startsWith("is-on-"),
    };
  }
  const substring = condition === "contains" || condition === "does-not-contain";
  return {
    ...base,
    value,
    op: substring ? "contains" : "is",
    positive: condition !== "does-not-contain" && condition !== "is-not",
  };
};

export const boardFilterInputs = (
  input: Partial<KanbanRendererQueryParams>,
  definitions: StoredTag[],
  today: string,
  attributes: KanbanRendererAttributeDescriptor[],
) => {
  const tags = new Map(definitions.map((tag) => [ticketTagAttributeId(tag), tag]));
  const filters = input.filter ? [input.filter, ...(input.filter.groups ?? [])] : [];
  const rules = filters.flatMap((group) => {
    const rules = group.rules.flatMap((rule) => ruleInput(rule, tags, today) ?? []);
    return rules.length ? [{ rules, any: group.conjunction === "or" }] : [];
  });
  const page = input.page;
  const search = page?.search.trim();
  const terms = search
    ? (page?.searchFields ?? page?.fields ?? ["title", "id"]).flatMap((attributeId) => {
        const type = attributes.find((attribute) => attribute.id === attributeId)?.type;
        if (type?.kind === "enum" || type?.kind === "enum-multi") {
          const labels = page?.presentation?.[attributeId]?.options;
          const options = labels?.length ? labels : type.options;
          const matches = options.filter(({ label }) =>
            (typeof label === "string" ? label : (label.default ?? label.$l10n))
              .toLowerCase()
              .includes(search.toLowerCase()),
          );
          return (
            ruleInput(
              { attributeId, condition: "is-any-of", value: matches.map((option) => option.value) },
              tags,
              today,
              true,
            ) ?? []
          );
        }
        return ruleInput({ attributeId, condition: "contains", value: search }, tags, today, true) ?? [];
      })
    : [];
  return { rules, search: search ? [{ any: true, rules: terms }] : [] };
};
