import type { CollectionPage, RecordModelSummary } from "@pstdio/sdk/extensions";
import { ticketTagAttributeId } from "./mappers";
import type { BoardView } from "./ticket-view-selection";

const readCounts = async (
  tag: string | undefined,
  options: Set<string>,
  id: string,
  summarize: (key: string) => Promise<RecordModelSummary>,
  countTag: (token: string) => Promise<number>,
) => {
  const counts = new Map<string, number>();
  if (tag) {
    for (const option of options) {
      const count = await countTag(JSON.stringify([tag, option]));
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
  countTag: (token: string) => Promise<number>,
) => {
  const tags = new Map(view.tags.map((tag) => [ticketTagAttributeId(tag), tag.id]));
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
