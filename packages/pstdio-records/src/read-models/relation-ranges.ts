import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import type { ModelQueryRow, ModelQuerySpec } from "./query";
import type { ModelOrderColumn } from "./sql";
import type { ModelPredicate } from "./types";
import { modelHash } from "./values";

/** Positive declared unions become ordered ranges; overlapping lanes retain physical deduplication. */
export const modelMembershipRanges = (
  predicate: ModelPredicate | undefined,
  args: JsonObject,
): ModelPredicate[] | undefined => {
  if (!predicate) return;
  if ("any" in predicate) return predicate.any.flatMap((child) => modelMembershipRanges(child, args) ?? [child]);
  if ("all" in predicate) {
    for (let index = 0; index < predicate.all.length; index++) {
      const ranges = modelMembershipRanges(predicate.all[index], args);
      if (ranges)
        return ranges.map((range) => ({ all: predicate.all.map((node, at) => (at === index ? range : node)) }));
    }
    return;
  }
  if (!("field" in predicate) || (predicate.op !== "in" && predicate.op !== "overlaps")) return;
  const declared = predicate.value;
  const values =
    declared && typeof declared === "object" && !Array.isArray(declared) && "parameter" in declared
      ? args[String(declared.parameter)]
      : declared;
  if (!Array.isArray(values)) return;
  const unique = new Map(values.map((value) => [modelHash(value), value]));
  return [...unique.values()].map((value) =>
    predicate.op === "overlaps"
      ? { field: predicate.field, op: "overlaps", value: [value] }
      : { field: predicate.field, op: "eq", value },
  );
};

export const modelRangesEmpty = (predicate: ModelPredicate | undefined, args: JsonObject) =>
  modelMembershipRanges(predicate, args)?.length === 0;

export interface ModelRangePartition {
  id: number;
  keys: readonly ModelOrderColumn[];
  resume(after: readonly SQLQueryBindings[]): ModelQuerySpec[];
}

interface RangeHead {
  partition: ModelRangePartition;
  specs: ModelQuerySpec[];
  head?: ModelQueryRow;
}
const compareRangeRows = (left: ModelQueryRow, right: ModelQueryRow, keys: readonly ModelOrderColumn[]) => {
  for (let index = 0; index < keys.length; index++) {
    const a = left[`k${index}`] as string | number;
    const b = right[`k${index}`] as string | number;
    if (a === b) continue;
    const order = a < b ? -1 : 1;
    return keys[index].direction === "asc" ? order : -order;
  }
  return 0;
};
const nextRangeHead = (groups: Iterable<RangeHead>) => {
  let chosen: RangeHead | undefined;
  let active = 0;
  for (const group of groups) {
    if (!group.head) continue;
    active++;
    if (!chosen || compareRangeRows(group.head, chosen.head!, group.partition.keys) < 0) chosen = group;
  }
  return { chosen, active };
};

const advanceRangeHeads = (
  groups: Iterable<RangeHead>,
  row: ModelQueryRow,
  read: (specs: readonly ModelQuerySpec[], limit: number) => ModelQueryRow[],
) => {
  for (const group of groups)
    if (group.head && compareRangeRows(group.head, row, group.partition.keys) === 0) {
      const after = group.partition.keys.map((_, index) => row[`k${index}`]);
      group.head = read(group.partition.resume(after), 1)[0];
    }
};

/** Keep one metadata head per admitted input range, plus the bounded output page. No source body or ID set. */
export const mergeModelRanges = (
  specs: readonly ModelQuerySpec[],
  limit: number,
  offset: number,
  read: (specs: readonly ModelQuerySpec[], limit: number) => ModelQueryRow[],
) => {
  if (!limit) return [];
  const groups = new Map<number, RangeHead>();
  for (const spec of specs) {
    const partition = spec.partition!;
    let group = groups.get(partition.id);
    if (!group) {
      group = { partition, specs: [] };
      groups.set(partition.id, group);
    }
    group.specs.push(spec);
  }
  for (const group of groups.values())
    group.head = read(
      group.specs.map(({ partition: _partition, ...spec }) => spec),
      1,
    )[0];
  const rows: ModelQueryRow[] = [];
  let skipped = 0;
  while (rows.length < limit) {
    const { chosen, active } = nextRangeHead(groups.values());
    if (!chosen?.head) break;
    const row = chosen.head;
    if (skipped < offset) skipped++;
    else rows.push(row);
    if (rows.length === limit) break;
    // With no competing range left, the remaining ordered rows are unique.
    // Read straight into the bounded page instead of preparing a seek for each item.
    if (active === 1 && skipped === offset) {
      const after = chosen.partition.keys.map((_, index) => row[`k${index}`]);
      rows.push(...read(chosen.partition.resume(after), limit - rows.length));
      break;
    }
    advanceRangeHeads(groups.values(), row, read);
  }
  return rows;
};
