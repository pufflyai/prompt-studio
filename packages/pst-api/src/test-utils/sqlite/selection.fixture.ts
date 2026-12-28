import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import {
  aggregateOptions,
  compareAggregateGroups,
  matchesPredicate,
  queryField,
  typedFieldValue,
} from "pst-sync/records";
import type {
  Json,
  StorageAggregateQuery,
  StoragePredicate,
  StorageRecordIndex,
  StorageRelatedSelection,
} from "pst-sync-contracts";

import { projectedFields } from "./metadata.fixture";

type Store = ReturnType<typeof openRecordStore>;
type Links = { outgoing: boolean; incoming: boolean };
const forward = [{ sourceField: "dependsOn", relatedField: "id", op: "contains" }];
const reverse = [{ sourceField: "id", relatedField: "dependsOn", op: "containedBy" }];

// Only the generated project's flat tickets can participate. There are no
// review records, placements, aliases, blocked reasons or legacy tickets.
function relationship(selection: StorageRelatedSelection, links: Links, active?: StoragePredicate) {
  if (selection.index === "review-request-state") return false;
  if (!active || !isDeepStrictEqual(selection.where, active) || selection.index !== "ticket-view" || selection.every)
    throw Error("Unsupported relationship");
  if (isDeepStrictEqual(selection.on, forward)) return links.outgoing;
  if (isDeepStrictEqual(selection.on, reverse)) return links.incoming;
  throw Error("Unsupported join");
}
function activeTickets(where?: StoragePredicate): StoragePredicate | undefined {
  if (!where) return;
  if ("all" in where || "any" in where) {
    for (const child of "all" in where ? where.all : where.any) {
      const found = activeTickets(child);
      if (found) return found;
    }
  }
  if ("exists" in where && where.exists.index === "ticket-view" && isDeepStrictEqual(where.exists.on, forward))
    return where.exists.where;
}

// Reuse the contract's predicate, expression and type semantics for projected
// values. Each callback sees one summary, never an ordered record or file body.
export function selection(index: StorageRecordIndex, where?: StoragePredicate, group?: string) {
  const active = group === "needsAttention" ? activeTickets(index.fields[group]?.cases?.[0]?.when) : undefined;
  const select = (value: Json, links: Links) => {
    const fields = value as Record<string, Json>;
    const related = (_: StorageRecordIndex, _value: Json, condition: StorageRelatedSelection) =>
      relationship(condition, links, active);
    const get = (name: string, up = 0): Json | undefined => {
      if (up) throw Error("Unsupported parent");
      if (projectedFields.has(name)) return fields[name];
      if (name === "deadlineId") return;
      const field = queryField(index, name);
      if (field.cases) {
        const selected = field.cases.find((entry) => matchesPredicate(index, value, entry.when, related, get));
        return typedFieldValue(
          { value: selected ? selected.value : (field.otherwise ?? null) },
          { type: field.type, path: ["value"] },
        );
      }
      if (!field.expression) throw Error(`Unsupported field ${name}`);
      return typedFieldValue(value, field, undefined, get);
    };
    if (!matchesPredicate(index, value, where, related, get)) return null;
    return JSON.stringify(group ? (get(group) ?? null) : null);
  };
  if (!active) return { select };
  const relation = {
    key: "$.id",
    references: "$.dependsOn",
    active: (value: Json) =>
      matchesPredicate(index, value, active, undefined, (name) => {
        if (name !== "archived" && name !== "statusId") throw Error("Unsupported relationship filter");
        return (value as Record<string, Json>)[name];
      }),
  };
  return { select, relation };
}

export function filteredAggregate(db: Store, q: StorageAggregateQuery, index: StorageRecordIndex) {
  const { groupBy, groupLimit } = aggregateOptions(index, q);
  if (groupBy.length > 1) throw Error("Unsupported grouping");

  const revision = db.revision();
  const buckets = db.selection.aggregate(selection(index, q.where, groupBy[0]), groupLimit ?? 500);
  if (db.revision() !== revision) throw Error("Stale counts");
  const groups = groupBy.length
    ? buckets
        .map(({ value, count }) => ({ value: Array.isArray(q.groupBy) ? [value] : value, count }))
        .sort((a, b) => compareAggregateGroups(q, a.value, b.value))
    : [];
  return { revision, count: buckets.reduce((sum, row) => sum + row.count, 0), groups };
}
