import type { Database } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import type { openRecordStore } from "pst-db/test-fixtures";
import { encodeQueryCursor, prepareRecordQuery, requestedRecordIndex, typedFieldValue } from "pst-sync/records";
import type {
  Json,
  StorageAggregateQuery,
  StoragePredicate,
  StorageQueryPage,
  StorageRecordIndex,
  StorageRecordQuery,
} from "pst-sync-contracts";

function selected(where?: StoragePredicate): string | undefined {
  if (!where) return;
  if ("all" in where && where.all.length === 1) return selected(where.all[0]);
  if ("field" in where && where.field === "statusId" && where.op === "eq" && typeof where.value === "string")
    return where.value;
  throw Error("Unsupported filter");
}

// A bounded test adapter for the generated current-schema project. Legacy
// collections and records without positions cannot be created in this fixture.
export function boardQueries(
  db: ReturnType<typeof openRecordStore>,
  core: Database,
  owner: { workbenchId: string; extensionId: string },
  check: () => void,
) {
  const definitions = new Map<string, StorageRecordIndex>();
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
    if (q.index === "ticket-view" && q.limit !== 0) throw Error("Unsupported view");

    if (q.related || q.textOrder || q.dependencyOrder || q.offset || Object.keys(q.formats ?? {}).length)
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
  const lookup = (q: StorageRecordQuery, limit: number, fields: string[], revision: string) => {
    if (q.where || q.cursor || q.orderBy || fields.join() !== "body") throw Error("Unsupported definition lookup");
    const rows = core
      .query<{ id: string; body: string }, [string, number]>(
        "SELECT id,body FROM definitions WHERE collection=? ORDER BY id LIMIT ?",
      )
      .all(q.index.slice(12), limit + 1);
    if (rows.length > limit) throw Error("Fixture exceeds definition bound");
    return rows.map((row) => ({ recordId: row.id, fields: { body: JSON.parse(row.body) }, revision }));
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
      const { limit, fields, identity, after } = await prepareRecordQuery(owner, index, q, revision, resolve);
      const result: StorageQueryPage = { records: [], cursor: null, revision };
      if (!limit) return result;
      if (q.index === "ticket-missing-position" || q.index === "unmigrated-planner-tickets") return result;
      if (q.index === "definitions:ticket-statuses" || q.index === "definitions:ticket-tags") {
        result.records = lookup(q, limit, fields, revision);
        return result;
      }
      checkOrder(q, index);
      const group = selected(q.where);
      if (after && typeof after.values[0] !== "string") throw Error("Invalid cursor");
      const page = db.page(
        limit,
        after ? { position: String(after.values[0]), id: after.recordId, revision, group } : undefined,
        group,
      );
      result.records = await Promise.all(
        page.rows.map(async (row) => {
          const values = row.fields as Record<string, Json>;
          const record = await db.read(row.id);
          const requested: Record<string, Json> = {};
          for (const field of fields) {
            if (!Object.hasOwn(values, field)) throw Error(`Unprojected field ${field}`);
            requested[field] = values[field]!;
          }
          return { recordId: row.id, revision: record.revision, fields: requested };
        }),
      );
      if (db.revision() !== revision) throw Error("Stale page");
      if (page.next)
        result.cursor = encodeQueryCursor({ identity, revision, values: [page.next.position], recordId: page.next.id });
      return result;
    },
    async aggregate(q: StorageAggregateQuery) {
      check();
      if (
        q.index !== "ticket-view-native" ||
        !Array.isArray(q.groupBy) ||
        q.groupBy.length !== 1 ||
        q.groupBy[0] !== "@group:status" ||
        q.metrics ||
        q.statistics ||
        q.fingerprint ||
        q.related ||
        Object.keys(q.formats ?? {}).length
      )
        throw Error("Unsupported aggregate");
      const field = requestedRecordIndex(resolve(q.index), q).fields["@group:status"];
      if (!field) throw Error("Missing group");
      const filter = selected(q.where);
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
      return { revision, count, groups: [...counts].map(([value, count]) => ({ value: [value], count })) };
    },
  };
}
