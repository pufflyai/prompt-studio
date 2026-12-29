import type { Database, SQLQueryBindings } from "bun:sqlite";
import type { StorageOwner } from "pst-sync";
import {
  aggregateOptions,
  aggregateSelection,
  compareQueryValues,
  compareRecords,
  createQueryPredicate,
  encodeQueryCursor,
  isLocaleQueryText,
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
import { sqliteRequest } from "../../db/sqlite/driver";
import { decodeProjectionValue } from "./record-projection-codec";
import { groupedCounts, projectedRows, registerProjectionMatch } from "./sqlite-projected-rows";
import { joinField, scalarSelection, scope } from "./sqlite-selection";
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
  return { definitions: dependencies.definitions, hasIdentity: dependencies.hasIdentity, index, revision };
}
type Plan = Awaited<ReturnType<typeof metadata>>;
function resolvePlan(plan: Plan) {
  const indexes = new Map(plan.definitions.map((index) => [index.name, index]));
  return {
    ...plan,
    resolve(name: string) {
      const index = indexes.get(name);
      if (!index) throw Error(`Storage index not installed: ${name}`);
      return index;
    },
  };
}
type Metadata = ReturnType<typeof resolvePlan>;
function identities(db: Database, owner: StorageOwner) {
  // Sorting inside the aggregate needs a newer SQLite than macOS 15 ships.
  // An ordered subquery can scan the whole project for every resource.
  // Read only the resource's aliases and apply the shared ordering below.
  const rows = db.query<
    { resource_id: string; kind: string; shorthand: string; aliases: string },
    [string, string, string, string]
  >(`SELECT n.kind,n.resource_id,n.shorthand,
 (SELECT json_group_array(a.shorthand) FROM resource_numbers a
 WHERE a.alias AND a.project_id=n.project_id AND a.resource_id=n.resource_id) as aliases
 FROM resource_numbers n JOIN owners o ON o.project_id=n.project_id AND o.extension_id='pstdio'
 JOIN records r ON r.owner_id=o.id AND r.record_id=n.resource_id
 WHERE n.current AND n.project_id=? AND n.extension_id=? AND n.kind=? AND n.resource_id=? AND r.revision IS NOT NULL AND NOT r.deleted`);
  return {
    get(key: string) {
      const [kind, id] = JSON.parse(key);
      if (!isLocaleQueryText(id)) return;
      const row = rows.get(owner.workbenchId, owner.extensionId, kind, id);
      return row
        ? { shorthand: row.shorthand, aliases: (JSON.parse(row.aliases) as string[]).sort(compareQueryValues) }
        : undefined;
    },
  };
}

function stringKeys(raw: string, reverse: boolean) {
  const value = decodeProjectionValue(JSON.parse(raw));
  const entries = reverse && Array.isArray(value) ? value : [value];
  return entries.filter((entry): entry is string => typeof entry === "string");
}

function joinTargets(db: Database, owner: StorageOwner) {
  // The first lookup uses the SQL predicate below. Only repeated lookups
  // from shared evaluators need a cache to avoid rescanning target keys.
  const buckets = new Map<string, Map<string, string[]> | null>();
  return function targets(target: StorageRecordIndex, field: string, reverse: boolean) {
    const key = JSON.stringify([target.name, field, reverse]);
    const cached = buckets.get(key);
    if (cached) return cached;
    if (cached === undefined) {
      buckets.set(key, null);
      return;
    }
    const { where, params } = scope(owner, target);
    const column = joinField(target, field, params);
    if (!column) return;
    const ids = new Map<string, string[]>();
    const rows = db.query<{ record_id: string; join_key: string | null }, SQLQueryBindings[]>(
      `WITH candidates AS (SELECT record_id,value,query_values FROM records WHERE ${where}) SELECT record_id,${column} AS join_key FROM candidates records`,
    );
    for (const row of rows.iterate(...params)) {
      if (row.join_key === null) continue;
      for (const entry of stringKeys(row.join_key, reverse)) {
        const matches = ids.get(entry) ?? [];
        matches.push(row.record_id);
        ids.set(entry, matches);
      }
    }
    buckets.set(key, ids);
    return ids;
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
  const targets = joinTargets(db, owner);
  const predicate = createQueryPredicate(
    (target, joins) => {
      for (const { field, value, op } of joins) {
        const reverse = op === "containedBy";
        if (target.fields[field]?.type !== (reverse ? "array" : "string")) continue;
        const ids = targets(target, field, reverse);
        if (!ids) continue;
        const keys = op === "contains" && Array.isArray(value) ? value : [value];
        const matches = new Set(keys.flatMap((key) => (typeof key === "string" ? (ids.get(key) ?? []) : [])));
        if (!matches.size) return [];
        const { where, params } = scope(owner, target);
        params.push(JSON.stringify([...matches]));
        return scan(
          target,
          undefined,
          { clause: `${where} AND record_id IN (SELECT value FROM json_each(?))`, params },
          true,
        );
      }
      const plan = scalarSelection(owner, target, {
        all: joins.map(({ field, value, op }) => {
          if (op === "contains" && Array.isArray(value)) return { field, value, op: "in" };
          return { field, value, op: op === "containedBy" ? "contains" : "eq" };
        }),
      });
      return scan(target, undefined, plan, true);
    },
    registry,
    resolve,
  );
  // Shared expressions and quantifiers can still use every independent
  // conjunct to narrow the scan. Never drop a branch under OR or NOT.
  function candidates() {
    if (native || !query.where || !("all" in query.where)) return native;
    const all = query.where.all.filter((child) => scalarSelection(owner, index, child, undefined, resolve));
    if (!all.length) return;
    const plan = scalarSelection(owner, index, { all }, undefined, resolve);
    if (plan && after !== undefined) plan.clause += ` AND record_id>?${plan.params.push(after)}`;
    return plan;
  }
  function* matching() {
    for (const record of scan(index, after, candidates(), !native)) {
      if (!native && index.identity && !recordQueryIdentity(index, record, registry)) continue;
      if (native || predicate.matches({ index, record }, query.where)) yield record;
    }
  }
  return { rows: matching(), read: predicate.read, materialized: () => materialized };
}

type Page = Awaited<ReturnType<typeof prepareRecordQuery>>;
function pageSelection(db: Database, owner: StorageOwner, query: StorageRecordQuery, meta: Metadata, page: Page) {
  const { index } = meta;
  const graph = query.dependencyOrder;
  const native =
    !graph && !query.textOrder ? scalarSelection(owner, index, query.where, page, meta.resolve) : undefined;
  const offset = native ? 0 : page.offset;
  const sorted = !native && !!index.orderBy?.length;
  // A locale or dependency order still needs the shared comparator. Apply the
  // filter in SQLite and move only the fields needed by that sort into JS.
  const filtered =
    !native && (graph || sorted) ? scalarSelection(owner, index, query.where, undefined, meta.resolve) : undefined;
  const source =
    (filtered &&
      projectedRows(db, index, filtered, [
        ...page.fields,
        ...(index.orderBy ?? []).map((order) => order.field),
        ...(graph ? [graph.idField, graph.dependenciesField] : []),
      ])) ??
    selection(db, owner, query, meta, sorted ? undefined : page.after?.recordId, native ?? filtered);
  return { source, offset, sorted };
}
function readPage(db: Database, owner: StorageOwner, query: StorageRecordQuery, meta: Metadata, page: Page) {
  const { index } = meta;
  const graph = query.dependencyOrder;
  const { source, offset, sorted } = pageSelection(db, owner, query, meta, page);
  const selected: Candidate[] = [];
  const compare = (a: Candidate, b: Candidate) => compareRecords(index, a, b);
  const bound = offset + page.limit + 1;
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
  const plan = await metadata(query, read, getRevision);
  const { materialized, ...result } = await sqliteRequest(tx, { type: "page", owner, query, plan });
  diagnostics?.({ phase: "records-queried", owner, records: result.records.length, materialized });
  return result;
}
export type PageRequest = { type: "page"; owner: StorageOwner; query: StorageRecordQuery; plan: Plan };
export async function executePage(db: Database, { owner, query, plan }: PageRequest) {
  registerProjectionMatch(db);
  // Structured cloning cannot transfer the query-local WeakMap used by the comparator.
  const meta = resolvePlan({ ...plan, index: requestedRecordIndex(plan.index, { textOrder: query.textOrder }) });
  const { index, revision } = meta;
  const page = await prepareRecordQuery(owner, index, query, revision, meta.resolve);
  if (!page.limit) {
    return { materialized: 0, revision, records: [], cursor: null };
  }

  const { source, visible, hasMore } = readPage(db, owner, query, meta, page);
  const last = visible.at(-1);
  const records = visible.map(({ record }) => ({
    recordId: record.recordId,
    revision: record.revision,
    fields: Object.fromEntries(page.fields.map((field) => [field, source.read(index, record, field) ?? null])),
  }));

  return {
    materialized: source.materialized(),
    revision,
    records,
    cursor:
      last && hasMore
        ? encodeQueryCursor({ identity: page.identity, revision, recordId: last.recordId, values: last.values })
        : null,
  };
}

export async function sqliteAggregate(
  tx: object,
  owner: StorageOwner,
  query: StorageAggregateQuery,
  read: Resolve,
  getRevision: Revision,
) {
  const plan = await metadata(query, read, getRevision);
  return sqliteRequest(tx, { type: "aggregate", owner, query, plan });
}
export type AggregateRequest = { type: "aggregate"; owner: StorageOwner; query: StorageAggregateQuery; plan: Plan };
export async function executeAggregate(db: Database, { owner, query, plan }: AggregateRequest) {
  registerProjectionMatch(db);
  const meta = resolvePlan(plan);
  const { index, revision } = meta;
  const options = aggregateOptions(index, query);
  validatePredicate(index, query.where, 0, meta.resolve);
  validateComputedConditions(index, meta.resolve);

  const native = scalarSelection(owner, index, query.where, undefined, meta.resolve);
  if (native && !query.metrics && !query.statistics && !query.fingerprint && !query.groupBy) {
    const { clause: where, params } = native;
    const row = db
      .query<{ n: number }, SQLQueryBindings[]>(`SELECT count(*) AS n FROM records WHERE ${where}`)
      .get(...params)!;
    return { revision, count: row.n, groups: [] };
  }
  if (native && query.groupBy && !query.metrics && !query.statistics && !query.fingerprint) {
    const result = groupedCounts(db, index, query, native, options);
    if (result) return { revision, ...result };
  }
  const source =
    (native &&
      projectedRows(db, index, native, [
        ...options.groupBy,
        ...options.metrics.map(([, metric]) => metric.field),
        ...options.statistics.map(([, statistic]) => statistic.field),
        ...(query.fingerprint ?? []),
      ])) ??
    selection(db, owner, query, meta, undefined, native);
  return aggregateSelection(index, query, source.rows, revision, undefined, [], meta.resolve, source.read);
}
