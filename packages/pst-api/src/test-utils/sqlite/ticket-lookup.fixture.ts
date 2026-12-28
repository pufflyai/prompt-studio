import { ticketViewIndex } from "planner/testing/records";
import type { openRecordStore } from "pst-db/test-fixtures";
import { compareQueryValues, storageRecordId, typedFieldValue } from "pst-sync/records";
import type { Json, StoragePredicate, StorageRecordIndex } from "pst-sync-contracts";
import { projectedFields } from "./metadata.fixture";

type Card = Record<string, Json>;
const address = (id: string) => storageRecordId(["project", "p", "kv"], `ticket:${id}`);
const schema = ticketViewIndex as StorageRecordIndex;

const parentFields = new Set(["breadcrumb", "parentShorthand"]);
export function referencesField(
  input: unknown,
  index: StorageRecordIndex,
  names: ReadonlySet<string>,
  visited = new Set<string>(),
): boolean {
  if (!input || typeof input !== "object") return false;
  for (const [key, value] of Object.entries(input)) {
    if (key === "literal" || key === "value") continue;
    if (key === "field" && typeof value === "string" && !visited.has(value)) {
      if (names.has(value)) return true;
      visited.add(value);
      if (referencesField(index.fields[value], index, names, visited)) return true;
    }
    if (referencesField(value, index, names, visited)) return true;
  }
  return false;
}

export type TicketLookup = ReturnType<typeof ticketLookup>;

// Keep lookups local to a single revision-checked page or aggregate.
// The projection stores one edge. No descendant writes or materialized paths.
export function ticketLookup(
  db: ReturnType<typeof openRecordStore>,
  resolveNumber: (name: string) => string | undefined,
  placements?: ReadonlyMap<string, string | null>,
) {
  type Edge = Pick<Card, "id" | "shorthand" | "parentId" | "archived">;
  const seen = new Map<string, Edge | undefined>();
  const read = (id: Json | undefined) => {
    if (typeof id !== "string") return;
    if (!seen.has(id)) {
      const row = db.selection.keys(address(id), ["$.shorthand", "$.parentId", "$.archived"]);
      seen.set(id, row ? { id, shorthand: row[0]!, parentId: row[1]!, archived: row[2]! } : undefined);
    }
    return seen.get(id);
  };
  function* lineage(row: Card) {
    const visited = new Set<Json | undefined>();

    for (
      let current: Partial<Edge> | undefined = row;
      current && !visited.has(current.id);
      current = read(current.parentId)
    ) {
      visited.add(current.id);
      yield current;
    }
  }
  function path(row: Card) {
    if (row.parentId == null) return row.shorthand;
    const labels = Array.from(lineage(row), (edge) => edge.shorthand);
    return labels.reverse().join(schema.hierarchy!.separator);
  }
  // A token that cannot touch the separator occurs in a path exactly
  // when it occurs in a label. Reuse an ancestor's answer for this query
  // only. Never cache the full breadcrumb or propagate an edit to children.
  function tokenSearch(input: string) {
    const token = input.toLowerCase();
    if ([...schema.hierarchy!.separator].some((c) => token.includes(c))) return;
    const hits = new Map<string, boolean>();
    const matches = (edge: Partial<Edge>) => String(edge.shorthand).toLowerCase().includes(token);
    const find = (row: Card, pending: string[]) => {
      for (const current of lineage(row)) {
        const id = String(current.id);
        const previous = hits.get(id);
        if (previous !== undefined) return previous;
        if (seen.has(id)) pending.push(id);
        if (matches(current)) return true;
      }
      return false;
    };
    return (row: Card) => {
      if (row.parentId == null) return matches(row);
      const pending: string[] = [];
      const hit = find(row, pending);
      for (const id of pending) hits.set(id, hit);
      return hit;
    };
  }
  function field(row: Card, name: string) {
    if (name === "deadlineId") {
      if (!placements) throw Error("Missing placement lookup");
      return placements.get(String(row.id));
    }
    if (name === "breadcrumb") return path(row);
    if (name === "parentShorthand") return read(row.parentId)?.shorthand;
    return row[name];
  }
  function parents(ids: string[]) {
    return [...new Set(ids)]
      .flatMap((id) => {
        const fields = db.selection.get(address(id)) as Card | undefined;
        return fields ? [{ id: address(id), fields }] : [];
      })
      .sort((a, b) => compareQueryValues(a.fields.position, b.fields.position) || compareQueryValues(a.id, b.id));
  }
  // The Planner rule requires a unique active linked prerequisite for each
  // number named by the strict legacy sentence. No aliases in this owner.
  function dependencyOnly(row: Card) {
    const refs = typedFieldValue(row, schema.fields.dependencyReasonRefs!);
    if (!Array.isArray(refs) || !Array.isArray(row.dependsOn)) return false;
    const links = new Set(row.dependsOn.map((v) => String(v).toLowerCase()));
    return refs.every((ref) => {
      const target = read(resolveNumber(String(ref)));
      return (
        target &&
        target.archived !== true &&
        target.shorthand === ref &&
        (links.has(String(target.id).toLowerCase()) || links.has(String(ref).toLowerCase()))
      );
    });
  }
  function prepare(
    index: StorageRecordIndex,
    where: StoragePredicate | undefined,
    group: string | string[] | undefined,
    attention: boolean,
  ) {
    const groups = Array.isArray(group) ? group : [group];
    if (referencesField([where, ...groups.map((field) => ({ field }))], index, parentFields)) {
      for (const id of db.selection.references("$.parentId")) read(id);
    }
    if (!attention) return;
    for (const blockedReason of db.selection.references("$.blockedReason")) {
      const refs = typedFieldValue({ blockedReason }, schema.fields.dependencyReasonRefs!);
      if (Array.isArray(refs)) for (const ref of refs) read(resolveNumber(String(ref)));
    }
  }
  const supports = (name: string) => name === "deadlineId" || projectedFields.has(name) || parentFields.has(name);
  return { field, parents, supports, dependencyOnly, prepare, tokenSearch };
}
