import type { SQLQueryBindings } from "bun:sqlite";
import type { JsonObject } from "../core/types";
import type { ModelQueryRow, ModelQuerySpec } from "./query";
import type { ModelOrderColumn } from "./sql";
import type { ModelPredicate } from "./types";
import { modelHash } from "./values";

/** Only positive, unconditional membership is partitioned. Each scalar equality range is disjoint. */
export const modelMembershipRanges = (
  predicate: ModelPredicate | undefined,
  args: JsonObject,
): ModelPredicate[] | undefined => {
  if (!predicate) return;
  if ("all" in predicate) {
    for (let index = 0; index < predicate.all.length; index++) {
      const ranges = modelMembershipRanges(predicate.all[index], args);
      if (ranges)
        return ranges.map((range) => ({ all: predicate.all.map((node, at) => (at === index ? range : node)) }));
    }
    return;
  }
  if (!("field" in predicate) || predicate.op !== "in") return;
  const declared = predicate.value;
  const values =
    declared && typeof declared === "object" && !Array.isArray(declared) && "parameter" in declared
      ? args[String(declared.parameter)]
      : declared;
  if (!Array.isArray(values) || !values.length) return;
  const unique = new Map(values.map((value) => [modelHash(value), value]));
  return [...unique.values()].map((value) => ({ field: predicate.field, op: "eq", value }));
};

export interface ModelRangePartition {
  id: number;
  keys: readonly ModelOrderColumn[];
  resume(after: readonly SQLQueryBindings[]): ModelQuerySpec[];
}

/** Keep one metadata head per admitted input range, plus the bounded output page. No source body or ID set. */
export const mergeModelRanges = (
  specs: readonly ModelQuerySpec[],
  limit: number,
  offset: number,
  read: (specs: readonly ModelQuerySpec[], limit: number) => ModelQueryRow[],
) => {
  const groups = new Map<number, { partition: ModelRangePartition; specs: ModelQuerySpec[]; head?: ModelQueryRow }>();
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
  const compare = (left: ModelQueryRow, right: ModelQueryRow, keys: readonly ModelOrderColumn[]) => {
    for (let index = 0; index < keys.length; index++) {
      const a = left[`k${index}`] as string | number;
      const b = right[`k${index}`] as string | number;
      if (a === b) continue;
      const order = a < b ? -1 : 1;
      return keys[index].direction === "asc" ? order : -order;
    }
    return 0;
  };
  const rows: ModelQueryRow[] = [];
  let skipped = 0;
  while (rows.length < limit) {
    let chosen: (typeof groups extends Map<number, infer T> ? T : never) | undefined;
    for (const group of groups.values())
      if (group.head && (!chosen || compare(group.head, chosen.head!, group.partition.keys) < 0)) chosen = group;
    if (!chosen?.head) break;
    const row = chosen.head;
    if (skipped < offset) skipped++;
    else rows.push(row);
    const after = chosen.partition.keys.map((_, index) => row[`k${index}`]);
    chosen.head = read(chosen.partition.resume(after), 1)[0];
  }
  return rows;
};
