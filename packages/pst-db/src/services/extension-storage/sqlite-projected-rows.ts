import type { Database, SQLQueryBindings } from "bun:sqlite";
import {
  type aggregateOptions,
  compareAggregateGroups,
  compareQueryValues,
  matchesPredicate,
  typedFieldValue,
} from "pst-sync/records";
import type {
  Json,
  StorageAggregateQuery,
  StorageIndexField,
  StoragePredicate,
  StorageRecord,
  StorageRecordIndex,
} from "pst-sync-contracts";
import { decodeProjectionValue, projectionStringBytes } from "./record-projection-codec";
import { joinField, scalarField, type scalarSelection } from "./sqlite-selection";

const registered = new WeakSet<Database>();
export function registerProjectionMatch(db: Database) {
  if (registered.has(db)) return;
  // SQLite passes just the projected JSON field. Keep the shared evaluator for
  // typed arrays, missing vs null and JavaScript's exact scalar text formatting.
  db.function("storage_matches", (raw, spec) => {
    const [type, condition, aliases]: [
      StorageIndexField["type"],
      Extract<StoragePredicate, { field: string }>,
      boolean?,
    ] = JSON.parse(String(spec));
    const value =
      raw === null ? undefined : typedFieldValue(decodeProjectionValue(JSON.parse(String(raw))), { type, path: [] });
    if (aliases && Array.isArray(value)) value.sort(compareQueryValues);
    return Number(matchesPredicate({ name: "projection", fields: {} }, null, condition, undefined, () => value));
  });
  db.function("storage_string_keys", (raw) => {
    const value = raw === null ? null : decodeProjectionValue(JSON.parse(String(raw)));
    return Array.isArray(value) && value.every((item) => typeof item === "string")
      ? JSON.stringify(value.map(projectionStringBytes))
      : "[]";
  });
  registered.add(db);
}

// Sorting by a viewer's locale, decimal sums and fingerprints have shared
// semantics. Feed those evaluators a stream of only the requested projections.
export function projectedRows(
  db: Database,
  index: StorageRecordIndex,
  plan: NonNullable<ReturnType<typeof scalarSelection>>,
  requested: string[],
) {
  const params = [...plan.params];
  const fields = [...new Set(requested)];
  const columns = fields.map((name) => joinField(index, name, params));
  if (!columns.length || !columns.every(Boolean)) return;
  const select = columns.map((column, i) => `${column} AS field${i}`);
  const sql = `WITH matching AS (SELECT record_id,revision,value,query_values FROM records WHERE ${plan.clause})
    SELECT record_id,revision,${select.join(",")} FROM matching records ORDER BY record_id`;
  let materialized = 0;
  function* rows() {
    const statement = db.prepare<
      { record_id: string; revision: string; [key: string]: string | null },
      SQLQueryBindings[]
    >(sql);
    try {
      for (const row of statement.iterate(...params)) {
        const value: Record<string, Json> = Object.create(null);
        for (const [i, name] of fields.entries()) {
          const field = row[`field${i}`];
          if (field != null) value[name] = decodeProjectionValue(JSON.parse(field));
        }
        materialized++;
        yield {
          recordId: row.record_id,
          revision: row.revision,
          value,
          exists: true,
          deleted: false,
          asset: null,
          shared: null,
        };
      }
    } finally {
      statement.finalize();
    }
  }
  const read = (index: StorageRecordIndex, record: StorageRecord, field: string) =>
    typedFieldValue(record.value, { type: index.fields[field]!.type, path: [field] });
  return { rows: rows(), read, materialized: () => materialized };
}

// Group the projected values in SQLite. Moving every matching body into JS
// just to compute counts makes a filtered page proportional to document size.
export function groupedCounts(
  db: Database,
  index: StorageRecordIndex,
  query: StorageAggregateQuery,
  plan: NonNullable<ReturnType<typeof scalarSelection>>,
  options: ReturnType<typeof aggregateOptions>,
) {
  const { groupBy, groupLimit } = options;
  const params = [...plan.params];
  const { clause } = plan;
  const keys = groupBy.map((name) => scalarField(index, name, (value) => `?${params.push(value)}`, "group"));
  if (!keys.every(Boolean)) return;
  const limit = groupLimit === undefined ? "" : ` LIMIT ${groupLimit + 1}`;
  const statement = `WITH matching AS (SELECT record_id,value,query_values FROM records WHERE ${clause}) SELECT ${keys.join(",")},count(*) FROM matching records GROUP BY ${keys.map((_, i) => i + 1).join(",")}${limit}`;
  const rows = db.query<unknown, SQLQueryBindings[]>(statement).values(...params);
  if (groupLimit !== undefined && rows.length > groupLimit)
    throw Error(`Aggregate has more than ${groupLimit} groups; narrow its selection`);
  let count = 0;
  const groups = rows.map((row) => {
    const n = Number(row[groupBy.length]);
    count += n;
    const fields = groupBy.map((field, i): Json => {
      const value = row[i];
      if (value === null) return null;
      const type = index.fields[field]!.type;
      if (type === "string") return decodeProjectionValue(JSON.parse(String(value)));
      return type === "boolean" ? Boolean(value) : Number(value);
    });
    return { value: typeof query.groupBy === "string" ? fields[0]! : fields, count: n };
  });
  return { count, groups: groups.sort((a, b) => compareAggregateGroups(query, a.value, b.value)) };
}
