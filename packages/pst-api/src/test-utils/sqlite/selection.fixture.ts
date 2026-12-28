import { isDeepStrictEqual } from "node:util";
import { dependencyOnlyBlocker } from "planner/testing/records";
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

import type { TicketLookup } from "./ticket-lookup.fixture";

type Store = ReturnType<typeof openRecordStore>;
type Links = { outgoing: boolean; incoming: boolean };
const forward = [{ sourceField: "dependsOn", relatedField: "id", op: "contains" }];
const reverse = [{ sourceField: "id", relatedField: "dependsOn", op: "containedBy" }];

// This generated project has no review records, placements, aliases or legacy tickets.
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

type Match = (
  value: Record<string, Json>,
  related: Parameters<typeof matchesPredicate>[3],
  get: Parameters<typeof matchesPredicate>[4],
) => boolean;

// Plan one shared path search, including when nested in a saved filter.
// Other conditions keep the SDK evaluator. Bound extra state to one map.
function predicate(index: StorageRecordIndex, lookup: TicketLookup, where?: StoragePredicate) {
  let planned = false;
  const visit = (node?: StoragePredicate): Match => {
    if (!node) return () => true;
    if ("all" in node) {
      const parts = node.all.map(visit);
      return (v, r, get) => parts.every((test) => test(v, r, get));
    }
    if ("any" in node) {
      const parts = node.any.map(visit);
      return (v, r, get) => parts.some((test) => test(v, r, get));
    }
    if ("not" in node) {
      const part = visit(node.not);
      return (v, r, get) => !part(v, r, get);
    }
    if (
      !planned &&
      "field" in node &&
      node.field === "breadcrumb" &&
      (node.op === "textContains" || node.op === "contains") &&
      typeof node.value === "string"
    ) {
      const test = lookup.tokenSearch(node.value);
      if (test) {
        planned = true;
        return test;
      }
    }
    return (v, r, get) => matchesPredicate(index, v, node, r, get);
  };
  return visit(where);
}

// Reuse the contract's predicate, expression and type semantics for projected
// values. Each callback sees one summary, never an ordered record or file body.
export function selection(
  lookup: TicketLookup,
  index: StorageRecordIndex,
  where?: StoragePredicate,
  group?: string | string[],
) {
  const active = (Array.isArray(group) ? group.includes("needsAttention") : group === "needsAttention")
    ? activeTickets(index.fields.needsAttention?.cases?.[0]?.when)
    : undefined;
  lookup.prepare(index, where, group, !!active);
  const test = predicate(index, lookup, where);
  const select = (value: Json, links: Links) => {
    const fields = value as Record<string, Json>;
    const related = (_: StorageRecordIndex, _value: Json, condition: StorageRelatedSelection) =>
      condition.every && isDeepStrictEqual({ exists: condition }, dependencyOnlyBlocker)
        ? lookup.dependencyOnly(fields)
        : relationship(condition, links, active);
    const get = (name: string, up = 0): Json | undefined => {
      if (up) throw Error("Unsupported parent");
      if (lookup.supports(name)) return lookup.field(fields, name);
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
    if (!test(fields, related, get)) return null;
    if (!group) return "null";
    return JSON.stringify(Array.isArray(group) ? group.map((field) => get(field) ?? null) : (get(group) ?? null));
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

export function filteredAggregate(
  db: Store,
  lookup: TicketLookup,
  q: StorageAggregateQuery,
  index: StorageRecordIndex,
) {
  const { groupBy, groupLimit } = aggregateOptions(index, q);

  const revision = db.revision();
  const buckets = db.selection.aggregate(selection(lookup, index, q.where, q.groupBy), groupLimit ?? 500);
  if (db.revision() !== revision) throw Error("Stale counts");
  const groups = groupBy.length ? buckets.sort((a, b) => compareAggregateGroups(q, a.value, b.value)) : [];
  return { revision, count: buckets.reduce((sum, row) => sum + row.count, 0), groups };
}
