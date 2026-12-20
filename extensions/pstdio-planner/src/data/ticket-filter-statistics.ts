import type {
  CollectionPage,
  RecordModelExpression as Expression,
  RecordModelField,
  RecordModelSummary,
} from "@pstdio/sdk/extensions";
import { field, op, parameter } from "./board-filter";
import { ticketTagAttributeId } from "./mappers";
import { isSingleSelectTicketTag } from "./ticket-tags";
import type { BoardView } from "./ticket-view-selection";
import type { StoredTag } from "./types";

// A type change can leave several old choices on a single-select ticket.
// Index the first surviving option, the same one as the row and its group.
export const singleSelectInputs = (tags: StoredTag[]) =>
  tags.filter(isSingleSelectTicketTag).map((tag) => ({
    id: tag.id,
    tokens: Object.fromEntries(tag.options.map(({ id }) => [id, JSON.stringify([tag.id, id])])),
  }));
const spec = (key: string): Expression => ({ get: { variable: "tag" }, key });
const token = (key: Expression): Expression => ({ get: spec("tokens"), key });
const choice = op("first", {
  each: { get: field("tags"), key: spec("id") },
  as: "id",
  mode: "filter",
  where: op("isString", token({ variable: "id" })),
});
export const singleSelectOptions: RecordModelField = {
  type: "array",
  derive: {
    kind: "expression",
    expression: {
      each: { each: parameter("singleSelect"), as: "tag", mode: "map", where: token(choice) },
      as: "token",
      mode: "filter",
      where: op("isString", { variable: "token" }),
    },
  },
};

const readCounts = async (
  tag: StoredTag | undefined,
  options: Set<string>,
  id: string,
  summarize: (key: string) => Promise<RecordModelSummary>,
  countTag: (token: string, single: boolean) => Promise<number>,
) => {
  const counts = new Map<string, number>();
  if (tag) {
    for (const option of options) {
      const count = await countTag(JSON.stringify([tag.id, option]), isSingleSelectTicketTag(tag));
      if (count) counts.set(option, count);
    }
    return counts;
  }
  for (const { values, count } of (await summarize(id)).groups) {
    const value = values[0];
    if (typeof value === "string" && options.has(value)) counts.set(value, count);
  }
  return counts;
};

export const readTicketFilterStatistics = async (
  view: BoardView,
  population: number,
  summarize: (key: string) => Promise<RecordModelSummary>,
  countTag: (token: string, single: boolean) => Promise<number>,
) => {
  const tags = new Map(view.tags.map((tag) => [ticketTagAttributeId(tag), tag]));
  const result: NonNullable<CollectionPage["statistics"]> = {};
  for (const { id, filterable, type } of view.attributes) {
    if (!filterable || (type.kind !== "enum" && type.kind !== "enum-multi")) continue;
    const tag = tags.get(id);
    const counts = await readCounts(tag, new Set(type.options.map((option) => option.value)), id, summarize, countTag);
    result[id] = {
      type: "top-values",
      values: [...counts].map(([label, count]) => ({
        label,
        count,
        percentage: population ? (100 * count) / population : 0,
      })),
    };
  }
  return result;
};
