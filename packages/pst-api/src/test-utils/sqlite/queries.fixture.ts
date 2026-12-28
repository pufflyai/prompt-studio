import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import {
  aggregateOptions,
  collectionRecordPrefix,
  compareAggregateGroups,
  encodeQueryCursor,
  prepareRecordQuery,
  requestedRecordIndex,
  typedFieldValue,
  validateComputedConditions,
  validatePredicate,
} from "pst-sync/records";
import type {
  Json,
  StorageAggregateQuery,
  StoragePredicate,
  StorageQueryPage,
  StorageRecordIndex,
  StorageRecordQuery,
} from "pst-sync-contracts";
import { computedMilestone, placementsFor, progress } from "./milestones.fixture";
import { filteredAggregate, selection } from "./selection.fixture";
import { type TicketLookup, ticketLookup } from "./ticket-lookup.fixture";

function selected(where?: StoragePredicate): string | null | undefined {
  if (!where) return;
  if ("all" in where && where.all.length === 1) return selected(where.all[0]);
  if ("field" in where && where.field === "statusId" && where.op === "eq" && typeof where.value === "string")
    return where.value;
  return null;
}

// A bounded test adapter for the generated current-schema project. Legacy
// collections and records without positions cannot be created in this fixture.
export function boardQueries(
  db: ReturnType<typeof openRecordStore>,
  owner: { workbenchId: string; extensionId: string },
  check: () => void,
  resolveNumber: (name: string) => string | undefined,
  initial: StorageRecordIndex[] = [],
) {
  const unmigrated = "unmigrated-planner-tickets";
  const requireMigrated = async (revision: string) => {
    const prefix = collectionRecordPrefix("project", owner.workbenchId, "tickets");
    if ((await db.namespacePage(prefix, 1)).records.length) throw Error("Legacy tickets require migration");
    if (db.revision() !== revision) throw Error("Stale migration probe");
  };
  const definitions = new Map<string, StorageRecordIndex>(initial.map((d) => [d.name, d]));
  const resolve = (name: string) => {
    const index = definitions.get(name);
    if (!index) throw Error("Unknown query");
    return index;
  };
  const validate = (q: StorageRecordQuery) => {
    if (
      q.index === "ticket-missing-position" &&
      !isDeepStrictEqual(q.where, { field: "position", op: "in", value: [null, ""] })
    )
      throw Error("Unsupported position probe");
    if (
      q.index === "ticket-view" &&
      !parentIds(q) &&
      q.limit !== 0 &&
      !(
        q.limit === 1 &&
        q.fields?.length === 0 &&
        q.orderBy?.length === 0 &&
        !q.cursor &&
        isDeepStrictEqual(q.where, { field: "createdCalendarOnly", op: "eq", value: true })
      )
    )
      throw Error("Unsupported view");

    if (
      q.related ||
      q.textOrder ||
      q.dependencyOrder ||
      (q.offset && q.index !== "ticket-view-native") ||
      Object.keys(q.formats ?? {}).length
    )
      throw Error("Unsupported query");
  };
  const checkOrder = (q: StorageRecordQuery, index: StorageRecordIndex) => {
    if (
      q.index !== "ticket-view-native" ||
      index.orderBy?.length !== 1 ||
      index.orderBy[0]?.field !== "position" ||
      index.orderBy[0].direction !== "asc"
    )
      throw Error("Unsupported order");
  };
  const lookup = async (
    q: StorageRecordQuery,
    index: StorageRecordIndex,
    prepared: Awaited<ReturnType<typeof prepareRecordQuery>>,
    revision: string,
  ) => {
    // A storage observer can change an unrelated ticket during the async
    // read. Restart only a first page. Cursors must keep their snapshot.
    for (let i = 0; i < 8; i++) {
      check();
      const { limit, fields, identity, after } = prepared;
      const result: StorageQueryPage = { records: [], cursor: null, revision };
      const prefix = definitionPrefix(q, index, fields, owner.workbenchId);
      const page = await db.namespacePage(prefix, limit, after?.recordId);
      if (db.revision() !== revision) {
        if (q.cursor) throw Error("Stale page");
        revision = db.revision();
        prepared = await prepareRecordQuery(owner, index, q, revision, resolve);
        continue;
      }
      result.records = page.records.map((row) => ({
        recordId: row.recordId,
        revision: row.revision,
        fields: { body: (row.value as { value: Json }).value },
      }));
      if (page.next) result.cursor = encodeQueryCursor({ identity, revision, values: [], recordId: page.next });
      return result;
    }
    throw Error("Concurrent definition changes");
  };
  return {
    async defineIndexes(indexes: StorageRecordIndex[]) {
      definitions.clear();
      for (const index of indexes) definitions.set(index.name, index);
    },
    async query(q: StorageRecordQuery): Promise<StorageQueryPage> {
      check();
      const revision = db.revision();
      const index = requestedRecordIndex(resolve(q.index), q);
      validate(q);
      const prepared = await prepareRecordQuery(owner, index, q, revision, resolve);
      const { limit, fields } = prepared;
      const result: StorageQueryPage = { records: [], cursor: null, revision };
      if (!limit) return result;
      const cards = ticketLookup(db, resolveNumber, await placementsFor(db, revision, index, q.where, fields));
      const ids = parentIds(q);
      if (ids) {
        result.records = await ticketRows(db, index, cards, cards.parents(ids), fields);
        if (db.revision() !== revision) throw Error("Stale page");
        return result;
      }
      if (q.index === unmigrated) await requireMigrated(revision);
      if (["ticket-missing-position", unmigrated, "ticket-view"].includes(q.index)) return result;
      if (q.index === "definitions:ticket-statuses" || q.index === "definitions:ticket-tags") {
        return lookup(q, index, prepared, revision);
      }
      const page = readPage(db, cards, q, index, prepared, revision, checkOrder);
      result.records = await ticketRows(db, index, cards, page.rows, fields);
      if (db.revision() !== revision) throw Error("Stale page");
      result.cursor = page.cursor;
      return result;
    },
    async aggregate(q: StorageAggregateQuery) {
      check();
      if (
        (q.index !== "ticket-view-native" && q.index !== "ticket-view" && q.index !== unmigrated) ||
        q.statistics ||
        q.fingerprint ||
        q.related ||
        Object.keys(q.formats ?? {}).length
      )
        throw Error("Unsupported aggregate");
      const index = requestedRecordIndex(resolve(q.index), q);
      aggregateOptions(index, q);
      validateComputedConditions(index, resolve);
      validatePredicate(index, q.where, 0, resolve);
      if (q.index === "ticket-view") return progress(db, q);
      if (q.metrics) throw Error("Unsupported aggregate");
      if (q.index === unmigrated) {
        const revision = db.revision();
        await requireMigrated(revision);
        return { revision, count: 0, groups: [] };
      }
      const filter = selected(q.where);
      if (filter === null || !isDeepStrictEqual(q.groupBy, ["@group:status"])) {
        const revision = db.revision();
        const fields = Array.isArray(q.groupBy) ? q.groupBy : [q.groupBy];
        const placements = await placementsFor(db, revision, index, q.where, fields);
        if (db.revision() !== revision) throw Error("Stale counts");
        return filteredAggregate(db, ticketLookup(db, resolveNumber, placements), q, index);
      }
      return statusCounts(db, index, q, filter);
    },
  };
}

function definitionPrefix(q: StorageRecordQuery, index: StorageRecordIndex, fields: string[], workbenchId: string) {
  const prefix = collectionRecordPrefix("project", workbenchId, q.index.slice("definitions:".length));
  if (
    q.where ||
    q.orderBy ||
    q.computed ||
    fields.length !== 1 ||
    fields[0] !== "body" ||
    index.prefix !== prefix ||
    index.orderBy?.length ||
    !isDeepStrictEqual(index.fields.body, { path: ["value"], type: "object" })
  )
    throw Error("Unsupported definition lookup");

  return prefix;
}

// Planner loads up to 100 off-page parent summaries in one request.
// Only accept a complete set. Never return an unpageable partial result.
function parentIds(q: StorageRecordQuery) {
  if (
    q.index !== "ticket-view" ||
    q.cursor ||
    q.orderBy ||
    q.computed ||
    !q.where ||
    !("field" in q.where) ||
    q.where.field !== "id" ||
    q.where.op !== "in"
  )
    return;
  const ids = q.where.value;
  if (
    !Array.isArray(ids) ||
    ids.length > 100 ||
    ids.length > (q.limit ?? 0) ||
    !ids.every((id) => typeof id === "string")
  )
    return;
  return ids as string[];
}

async function ticketRows(
  db: ReturnType<typeof openRecordStore>,
  index: StorageRecordIndex,
  cards: TicketLookup,
  rows: ReturnType<typeof db.page>["rows"],
  fields: string[],
) {
  const selectedFields = fields.map((field) => {
    const computed = computedMilestone(index, field);
    if (!cards.supports(field) && !computed) throw Error(`Unprojected field ${field}`);
    return { field, computed };
  });
  return Promise.all(
    rows.map(async (row) => {
      const values = row.fields as Record<string, Json>;
      const record = await db.read(row.id);
      const requested: Record<string, Json> = {};
      for (const { field, computed } of selectedFields) {
        requested[field] =
          (computed
            ? typedFieldValue(values, computed, undefined, (name) => cards.field(values, name))
            : cards.field(values, field)) ?? null;
      }
      return { recordId: row.id, revision: record.revision, fields: requested };
    }),
  );
}

function readPage(
  db: ReturnType<typeof openRecordStore>,
  cards: TicketLookup,
  q: StorageRecordQuery,
  index: StorageRecordIndex,
  prepared: Awaited<ReturnType<typeof prepareRecordQuery>>,
  revision: string,
  checkOrder: (q: StorageRecordQuery, index: StorageRecordIndex) => void,
) {
  const { limit, identity, after } = prepared;
  if (
    q.index === "ticket-view-native" &&
    isDeepStrictEqual(index.orderBy, [
      { field: "createdInstant", direction: "desc" },
      { field: "position", direction: "asc" },
    ])
  ) {
    const instant = after?.values[0],
      position = after?.values[1];
    if (after && (typeof instant !== "number" || !Number.isSafeInteger(instant) || typeof position !== "string"))
      throw Error("Invalid cursor");
    const { rows, next } = db.selection.ordered(
      selection(cards, index, q.where).select,
      "$.createdInstant",
      limit,
      after ? { instant: Number(instant), position: String(position), id: after.recordId } : undefined,
      prepared.offset,
    );
    return {
      rows,
      cursor: next
        ? encodeQueryCursor({ identity, revision, values: [next.instant, next.position], recordId: next.id })
        : null,
    };
  }
  checkOrder(q, index);
  const group = selected(q.where);
  if (after && typeof after.values[0] !== "string") throw Error("Invalid cursor");
  const boundary = after ? { position: String(after.values[0]), id: after.recordId } : undefined;
  const { rows, next } =
    group === null
      ? db.selection.positioned(selection(cards, index, q.where).select, limit, boundary, prepared.offset)
      : db.page(limit, boundary ? { ...boundary, revision, group } : undefined, group, prepared.offset);
  return {
    rows,
    cursor: next ? encodeQueryCursor({ identity, revision, values: [next.position], recordId: next.id }) : null,
  };
}

function statusCounts(
  db: ReturnType<typeof openRecordStore>,
  index: StorageRecordIndex,
  q: StorageAggregateQuery,
  filter?: string,
) {
  const field = index.fields["@group:status"];
  if (!field) throw Error("Missing group");
  const { revision, groups } = db.page(1);
  const counts = new Map<Json, number>();
  let count = 0;
  for (const row of groups) {
    if (filter !== undefined && row.group !== filter) continue;
    const value =
      typedFieldValue(null, field, undefined, (name) => {
        if (name !== "statusId") throw Error("Unsupported grouping");
        return row.group;
      }) ?? null;
    counts.set(value, (counts.get(value) ?? 0) + row.count);
    count += row.count;
  }
  if (counts.size > (q.groupLimit ?? 500)) throw Error("Too many groups");
  return {
    revision,
    count,
    groups: [...counts]
      .map(([value, count]) => ({ value: [value], count }))
      .sort((a, b) => compareAggregateGroups(q, a.value, b.value)),
  };
}
