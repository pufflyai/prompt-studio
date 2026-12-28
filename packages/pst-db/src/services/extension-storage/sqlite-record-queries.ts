import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { StorageOwner } from "pst-sync";
import {
  aggregateOptions,
  aggregateSelection,
  compareRecords,
  createQueryPredicate,
  encodeQueryCursor,
  loadQueryIndexDependencies,
  orderDependencyRecords,
  prepareRecordQuery,
  recordQueryIdentity,
  requestedRecordIndex,
  validateComputedConditions,
  validatePredicate,
  validateRelatedQueryFields,
} from "pst-sync/records";
import type {
  Json,
  StorageAggregateQuery,
  StorageRecord,
  StorageRecordIndex,
  StorageRecordQuery,
} from "pst-sync-contracts";
import { sqliteRead } from "../../db/sqlite/driver";
import { decodeProjectionValue } from "./record-projection-codec";
import { scalarSelection, scope } from "./sqlite-selection";
import type { StorageDiagnostics } from "./storage-diagnostics";

type Resolve = (name: string) => Promise<StorageRecordIndex>;
type Revision = (identities: boolean) => Promise<string>;
type Candidate = { record: StorageRecord; recordId: string; values: Json[] };
type Input = StorageRecordQuery | StorageAggregateQuery;
async function metadata(query: Input, read: Resolve, getRevision: Revision) {
  validateRelatedQueryFields(query);
  const index = requestedRecordIndex(await read(query.index), query);
  const dependencies = await loadQueryIndexDependencies(index, query.where, async (name) =>
    requestedRecordIndex(await read(name), query.related?.[name] ?? {}),
  );
  const revision = await getRevision(dependencies.hasIdentity);
  return { ...dependencies, index, revision };
}
type Metadata = Awaited<ReturnType<typeof metadata>>;
function identities(db: Database, owner: StorageOwner) {
  const rows = db.query<
    { resource_id: string; kind: string; shorthand: string; aliases: string },
    [string, string, string, string]
  >(`SELECT n.kind,n.resource_id,n.shorthand,
 (SELECT json_group_array(a.shorthand ORDER BY a.shorthand) FROM resource_numbers a
 WHERE a.alias AND a.project_id=n.project_id AND a.resource_id=n.resource_id) as aliases
 FROM resource_numbers n JOIN owners o ON o.project_id=n.project_id AND o.extension_id='pstdio'
 JOIN records r ON r.owner_id=o.id AND r.record_id=n.resource_id
 WHERE n.current AND n.project_id=? AND n.extension_id=? AND n.kind=? AND n.resource_id=? AND r.revision IS NOT NULL AND NOT r.deleted`);
  return {
    get(key: string) {
      const [kind, id] = JSON.parse(key);
      const row = rows.get(owner.workbenchId, owner.extensionId, kind, id);
      return row ? { shorthand: row.shorthand, aliases: JSON.parse(row.aliases) as string[] } : undefined;
    },
  };
}

// The composite primary key bounds each scan by owner, address prefix and
// cursor. Do not fetch the journal, private metadata or document payloads.
function selection(
  db: Database,
  owner: StorageOwner,
  query: Input,
  meta: Metadata,
  after?: string,
  native?: ReturnType<typeof scalarSelection>,
) {
  const { index, resolve } = meta;
  const registry = meta.hasIdentity ? identities(db, owner) : new Map();
  let materialized = 0;
  function* scan(index: StorageRecordIndex, cursor?: string, plan?: typeof native, related = false) {
    const { where, params } = plan ? { where: plan.clause, params: plan.params } : scope(owner, index, cursor);
    const statement = db.prepare<{ record_id: string; revision: string; value: string | null }, SQLQueryBindings[]>(
      `SELECT record_id,revision,value FROM records WHERE ${where}${plan && !related ? "" : " ORDER BY record_id"}`,
    );
    try {
      for (const row of statement.iterate(...params)) {
        materialized++;
        yield {
          recordId: row.record_id,
          exists: true,
          deleted: false,
          revision: row.revision,
          value: row.value === null ? null : decodeProjectionValue(JSON.parse(row.value)),
          asset: null,
          shared: null,
        };
      }
    } finally {
      statement.finalize();
    }
  }
  // Evaluate related fields only when read. Nested iterators need independent
  // statements, even for a self-reference to the same collection.
  const predicate = createQueryPredicate(
    (target, equalities) => {
      const plan = scalarSelection(owner, target, {
        all: equalities.map(({ field, value }) => ({ field, value, op: "eq" })),
      });
      return scan(target, undefined, plan, true);
    },
    registry,
    resolve,
  );
  function* matching() {
    for (const record of scan(index, after, native)) {
      if (!native && index.identity && !recordQueryIdentity(index, record, registry)) continue;
      if (native || predicate.matches({ index, record }, query.where)) yield record;
    }
  }
  return { rows: matching(), read: predicate.read, materialized: () => materialized };
}

type Page = Awaited<ReturnType<typeof prepareRecordQuery>>;
function pageSelection(owner: StorageOwner, query: StorageRecordQuery, meta: Metadata, page: Page) {
  const { index } = meta;
  return !query.dependencyOrder && !query.textOrder ? scalarSelection(owner, index, query.where, page) : undefined;
}
function readPage(db: Database, owner: StorageOwner, query: StorageRecordQuery, meta: Metadata, page: Page) {
  const { index } = meta;
  const native = pageSelection(owner, query, meta, page);
  const offset = native ? 0 : page.offset;
  const sorted = !native && !!index.orderBy?.length;
  const source = selection(db, owner, query, meta, sorted ? undefined : page.after?.recordId, native);
  const selected: Candidate[] = [];
  const compare = (a: Candidate, b: Candidate) => compareRecords(index, a, b);
  const bound = offset + page.limit + 1;
  const graph = query.dependencyOrder;
  for (const record of source.rows) {
    const values = (index.orderBy ?? []).map((order) => source.read(index, record, order.field) ?? null);
    const item = { record, recordId: record.recordId, values };
    if (sorted && page.after && compareRecords(index, item, page.after) <= 0) continue;
    selected.push(item);
    if (graph) continue;
    if (!sorted && selected.length >= bound) break;
    if (sorted && selected.length >= 2 * bound) {
      selected.sort(compare);
      selected.length = bound;
    }
  }
  if (sorted) selected.sort(compare);
  const visible = graph
    ? orderDependencyRecords(
        selected,
        ({ record }) => source.read(index, record, graph.idField),
        ({ record }) => source.read(index, record, graph.dependenciesField),
        page.limit,
      )
    : selected.slice(offset, offset + page.limit);
  return { source, visible, hasMore: !graph && selected.length >= bound };
}
export async function sqlitePage(
  tx: object,
  owner: StorageOwner,
  query: StorageRecordQuery,
  read: Resolve,
  getRevision: Revision,
  diagnostics?: StorageDiagnostics,
) {
  const meta = await metadata(query, read, getRevision);
  const { index, revision } = meta;
  const page = await prepareRecordQuery(owner, index, query, revision, meta.resolve);
  if (!page.limit) {
    diagnostics?.({ phase: "records-queried", owner, records: 0, materialized: 0 });
    return { revision, records: [], cursor: null };
  }
  return sqliteRead(tx, (db) => {
    const { source, visible, hasMore } = readPage(db, owner, query, meta, page);
    const last = visible.at(-1);
    const records = visible.map(({ record }) => ({
      recordId: record.recordId,
      revision: record.revision,
      fields: Object.fromEntries(page.fields.map((field) => [field, source.read(index, record, field) ?? null])),
    }));
    diagnostics?.({ phase: "records-queried", owner, records: visible.length, materialized: source.materialized() });
    return {
      revision,
      records,
      cursor:
        last && hasMore
          ? encodeQueryCursor({ identity: page.identity, revision, recordId: last.recordId, values: last.values })
          : null,
    };
  });
}

export async function sqliteAggregate(
  tx: object,
  owner: StorageOwner,
  query: StorageAggregateQuery,
  read: Resolve,
  getRevision: Revision,
) {
  const meta = await metadata(query, read, getRevision);
  const { index, revision } = meta;
  aggregateOptions(index, query);
  validatePredicate(index, query.where, 0, meta.resolve);
  validateComputedConditions(index, meta.resolve);
  return sqliteRead(tx, async (db) => {
    const native = scalarSelection(owner, index, query.where);
    if (native && !query.metrics && !query.statistics && !query.fingerprint && !query.groupBy) {
      const { clause: where, params } = native;
      const row = db
        .query<{ n: number }, SQLQueryBindings[]>(`SELECT count(*) AS n FROM records WHERE ${where}`)
        .get(...params)!;
      return { revision, count: row.n, groups: [] };
    }
    const source = selection(db, owner, query, meta);
    return aggregateSelection(index, query, source.rows, revision, undefined, [], meta.resolve, source.read);
  });
}
