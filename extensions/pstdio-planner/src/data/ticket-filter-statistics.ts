import type { CollectionPage, StorageAggregateQuery, StoragePredicate } from "@pstdio/sdk/extensions";
import { ticketTagAttributeId } from "./mappers";
import { ticketViewComputedFields, ticketViewFields } from "./ticket-view-fields";
import type { prepareTicketViewQuery, TicketQueryContext } from "./ticket-view-selection";

type TicketView = Awaited<ReturnType<typeof prepareTicketViewQuery>>;
type Storage = TicketQueryContext["storage"];
type Statistic = NonNullable<CollectionPage["statistics"]>[string];
type Count = (input: Omit<StorageAggregateQuery, "index">) => ReturnType<Storage["records"]["aggregate"]>;
type Computed = NonNullable<StorageAggregateQuery["computed"]>;

interface Dimension {
  field: string;
  options: string[];
}

function addColumnCounts(
  results: Map<string, Map<string, number>>,
  batch: Dimension[],
  groups: Awaited<ReturnType<Count>>["groups"],
) {
  for (const [index, { field, options }] of batch.entries()) {
    const counts = new Map<string, number>();
    for (const { value, count } of groups) {
      if (!Array.isArray(value) || value.length !== batch.length) throw Error("Invalid filter group");
      const key = value[index];
      if (typeof key === "string" && options.includes(key)) counts.set(key, (counts.get(key) ?? 0) + count);
    }
    results.set(field, new Map([...counts].sort(([a], [b]) => (a < b ? -1 : 1))));
  }
}

// Bound combinations before asking storage for a tuple. A single-select
// expression can emit one declared option or no selection. Free-form IDs,
// multi-select fields and already grouped columns keep their own readers.
const jointCounts = async (
  count: Count,
  dimensions: Dimension[],
  all: StoragePredicate[],
  computed: Computed,
  formats: NonNullable<StorageAggregateQuery["formats"]>,
) => {
  const results = new Map<string, Map<string, number>>();
  const request = (batch: Dimension[]) => {
    const groupBy = batch.map(({ field }) => field);
    if (new Set(groupBy).size !== groupBy.length) return;
    const selected = ticketViewComputedFields(computed, [
      all,
      ...groupBy.map((field) => ({ field })),
      ...Object.values(formats),
    ]);
    if (Object.keys(selected).length + Object.keys(formats).length > 32) return;
    const input = { where: { all }, groupBy, groupLimit: 500, computed: selected };
    // Budget the full result on dense projects. The local aggregate cache counts
    // both query and result as UTF-16. Reserve room for owner, revision and index.
    let width = 40;
    let combinations = 1;
    for (const { options } of batch) {
      combinations *= options.length + 1;
      width += 1 + options.reduce((n, value) => Math.max(n, JSON.stringify(value).length), 4);
    }
    const length = JSON.stringify({ ...input, formats }).length + width * combinations;
    if (length <= 32_768 - 2048) return input;
  };
  const flush = async (batch: Dimension[]) => {
    if (batch.length < 2) return;
    const input = request(batch);
    if (!input) return;
    const { groups } = await count(input);
    addColumnCounts(results, batch, groups);
  };
  let batch: Dimension[] = [],
    bound = 1;
  for (const dimension of dimensions) {
    const size = dimension.options.length + 1;
    // The existing scalar reader orders non-BMP strings by Unicode code point.
    if (size <= 1 || size > 500 || dimension.options.some((value) => /[\uD800-\uDFFF]/.test(value))) continue;
    if (bound * size > 500 || batch.length >= 8 || (batch.length && !request([...batch, dimension]))) {
      await flush(batch);
      batch = [];
      bound = 1;
    }
    batch.push(dimension);
    bound *= size;
  }
  await flush(batch);
  return results;
};

const optionCounts = async (
  count: Count,
  field: string,
  tagId: string | undefined,
  options: string[],
  all: StoragePredicate[],
  computed: Computed,
  formatCount: number,
) => {
  const counts = new Map<string, number>();
  if (tagId === undefined) {
    for (let start = 0; start < options.length; start += 500) {
      const where: StoragePredicate = { all: [...all, { field, op: "in", value: options.slice(start, start + 500) }] };
      for (const { value, count: total } of (await count({ where, computed, groupBy: field, groupLimit: 500 })).groups)
        if (typeof value === "string") counts.set(value, total);
    }
    return counts;
  }
  // Multi-select options count tickets independently, including tickets with multiple selections.
  const batchSize = Math.max(1, Math.min(16, 32 - Object.keys(computed).length - formatCount));
  for (let start = 0; start < options.length; start += batchSize) {
    const batch = options.slice(start, start + batchSize);
    if (batch.length === 1) {
      const value = batch[0];
      counts.set(
        value,
        (await count({ where: { all: [...all, { field, op: "overlaps", value: [value] }] }, computed })).count,
      );
      continue;
    }
    const metrics: NonNullable<StorageAggregateQuery["metrics"]> = {};
    const match = { ...computed };
    for (const [index, value] of batch.entries()) {
      const key = `option:${index}`;
      match[key] = {
        type: "number",
        expression: {
          op: "if",
          args: [
            {
              each: { get: { field: "tags" }, key: tagId },
              as: "selection",
              mode: "some",
              where: { op: "eq", args: [{ variable: "selection" }, { literal: value }] },
            },
            { literal: 1 },
            { literal: 0 },
          ],
        },
      };
      metrics[key] = { field: key, operation: "sum" };
    }
    const aggregate = await count({ where: { all }, computed: match, metrics });
    for (const [index, value] of batch.entries()) counts.set(value, aggregate.metrics?.[`option:${index}`] ?? 0);
  }
  return counts;
};

export const readTicketFilterStatistics = async (storage: Storage, view: TicketView, page: CollectionPage) => {
  const descriptors = view.attributes.filter(
    (field) => field.filterable && (field.type.kind === "enum" || field.type.kind === "enum-multi"),
  );
  const computed = { ...view.scope.computed };
  const fields = ticketViewFields(view.attributes, view.tags, computed, new Set(descriptors.map(({ id }) => id)));
  const all = [view.scope.where, view.scope.search].filter((part) => part !== undefined);
  const tags = new Map(view.tags.map((tag) => [ticketTagAttributeId(tag), tag.id]));
  const formats = view.scope.formats;
  const count: Count = async (input) => {
    const result = await storage.records.aggregate({ index: view.scope.index, formats, ...input });
    if (result.revision !== page.revision) throw new Error("Collection query revision is stale; restart the query");
    return result;
  };
  const population = view.scope.visible
    ? page.groups.filter(({ parent }) => !parent).reduce((total, { count }) => total + count, 0)
    : page.filteredTotal;
  const grouped = (id: string) => view.scope.groups[0]?.field === id && view.scope.groups.length === 1;
  const dimensions = descriptors.flatMap(({ id, type }) => {
    const field = fields[id].field;
    if (grouped(id) || type.kind !== "enum" || !computed[field]) return [];
    if (!tags.has(id) && !["archiveState", "milestoneState", "needsAttention", "reviewRequests"].includes(field))
      return [];
    return [{ field, options: type.options.map((option) => option.value) }];
  });
  const combined = await jointCounts(count, dimensions, all, computed, formats ?? {});
  const result: Record<string, Statistic> = {};
  for (const { id, type } of descriptors) {
    if (type.kind !== "enum" && type.kind !== "enum-multi") continue;
    const options = type.options.map(({ value }) => value);
    const field = fields[id].field;
    const counts = grouped(id)
      ? page.groups.flatMap(({ value, count }) => (typeof value === "string" ? [[value, count] as const] : []))
      : (combined.get(field) ??
        (await optionCounts(
          count,
          field,
          type.kind === "enum-multi" ? tags.get(id) : undefined,
          options,
          all,
          ticketViewComputedFields(computed, [all, { field }, ...Object.values(formats ?? {})]),
          Object.keys(formats ?? {}).length,
        )));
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
