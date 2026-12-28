import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import { collectionRecordPrefix, compareQueryValues } from "pst-sync/records";
import type { StorageAggregateQuery, StoragePredicate, StorageRecordIndex } from "pst-sync-contracts";
import { referencesField } from "./ticket-lookup.fixture";

type Store = ReturnType<typeof openRecordStore>;
const deadline = new Set(["deadlineId"]);
const attributes = new Set(["milestone", "milestoneDate", "milestoneState"]);
export function computedMilestone(index: StorageRecordIndex, name: string) {
  const field = index.fields[name];
  if (!attributes.has(name) || !field?.expression) return;
  const allowed = new Set(["archived", "deadlineId"]);
  const invalid = new Set(Object.keys(index.fields).filter((key) => !allowed.has(key)));
  if (referencesField(field.expression, index, invalid)) throw Error("Unsupported milestone field");
  return field;
}

// The collection is keyed by ticket ID. Read only the placement namespace,
// in bounded batches. Keep references only for this revision and request.
async function placements(db: Store, revision: string) {
  const prefix = collectionRecordPrefix("project", "p", "timeline.placements");
  const result = new Map<string, string | null>();
  let cursor: string | undefined;
  do {
    const page = await db.namespacePage(prefix, 100, cursor);
    if (db.revision() !== revision) throw Error("Stale placement");
    for (const record of page.records) {
      const item = (record.value as { value: { ticketId: string; deadlineId: string | null } }).value;
      result.set(item.ticketId, item.deadlineId);
    }
    cursor = page.next;
  } while (cursor);
  return result;
}
export function placementsFor(
  db: Store,
  revision: string,
  index: StorageRecordIndex,
  where: StoragePredicate | undefined,
  fields: (string | undefined)[],
) {
  return referencesField([where, ...fields.map((field) => ({ field }))], index, deadline)
    ? placements(db, revision)
    : undefined;
}

export async function progress(db: Store, q: StorageAggregateQuery) {
  const done = q.computed?.completedMilestoneTicket?.cases?.[0]?.when;
  if (
    !done ||
    !("field" in done) ||
    done.field !== "statusId" ||
    done.op !== "in" ||
    !Array.isArray(done.value) ||
    !isDeepStrictEqual(q.where, { field: "archived", op: "ne", value: true }) ||
    q.groupBy !== "deadlineId" ||
    !isDeepStrictEqual(q.computed, {
      completedMilestoneTicket: { type: "number", cases: [{ when: done, value: 1 }], otherwise: 0 },
    }) ||
    !isDeepStrictEqual(q.metrics, { done: { operation: "sum", field: "completedMilestoneTicket" } })
  )
    throw Error("Unsupported progress");
  const revision = db.revision();
  const deadlines = await placements(db, revision);
  const completed = new Set(done.value);
  const groups = new Map<string | null, { value: string | null; count: number; metrics: { done: number } }>();
  let count = 0;
  const metrics = { done: 0 };
  for (const [id, archived, status] of db.selection.triples(["$.id", "$.archived", "$.statusId"])) {
    if (archived === true) continue;
    const value = deadlines.get(String(id)) ?? null;
    const bucket = groups.get(value) ?? { value, count: 0, metrics: { done: 0 } };
    bucket.count++;
    count++;
    if (completed.has(status!)) {
      bucket.metrics.done++;
      metrics.done++;
    }
    groups.set(value, bucket);
    if (groups.size > (q.groupLimit ?? 500)) throw Error("Too many groups");
  }
  if (db.revision() !== revision) throw Error("Stale counts");
  return {
    revision,
    count,
    metrics,
    groups: [...groups.values()].sort((a, b) => compareQueryValues(a.value, b.value)),
  };
}
