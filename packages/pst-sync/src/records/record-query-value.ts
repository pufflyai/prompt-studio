import {
  canonicalJson,
  type Json,
  type StoragePredicate,
  type StorageRecord,
  type StorageRecordIndex,
} from "pst-sync-contracts";
import { type QueryIdentities, recordQueryIdentity } from "./memory-query-identities";
import { compareQueryValues } from "./record-query";
import { indexedRecordMatches, indexedRecordValue } from "./record-query-collection";
import { queryField, typedFieldValue } from "./record-query-field";

// A database can restrict the candidates before decoding any document.
// Providers return live, in-scope rows in record ID order. The shared
// evaluator always checks joins and identity visibility itself.
export type QuerySource =
  | StorageRecord[]
  | ((index: StorageRecordIndex, joins: { field: string; value: Json; op?: string }[]) => Iterable<StorageRecord>);
type Lookup = { relatedField: string; op?: string; value: Json | undefined };
export function* relatedRecords(
  records: QuerySource,
  index: StorageRecordIndex,
  joins: Lookup[],
  identities?: Pick<QueryIdentities, "get">,
) {
  if (joins.some((join) => join.value == null)) return;
  if (joins.some((join) => join.op === "contains" && (!Array.isArray(join.value) || !join.value.length))) return;
  const conditions = joins.map((join) => ({ field: join.relatedField, value: join.value!, op: join.op }));
  const candidates = typeof records === "function" ? records(index, conditions) : records;
  for (const row of candidates) {
    if (row.deleted || (Array.isArray(records) && !indexedRecordMatches(index, row, records))) continue;
    if (index.identity && !recordQueryIdentity(index, row, identities)) continue;
    yield row;
  }
}

function firstMatching(source: QuerySource, rows: Iterable<StorageRecord>, matches: (row: StorageRecord) => boolean) {
  let selected: StorageRecord | undefined;
  for (const row of rows) {
    if (!matches(row)) continue;
    if (typeof source === "function") return row;
    if (!selected || compareQueryValues(row.recordId, selected.recordId) < 0) selected = row;
  }
  return selected;
}

export const recordQueryValue = (
  index: StorageRecordIndex,
  record: StorageRecord,
  name: string,
  identities?: Pick<QueryIdentities, "get">,
  records: QuerySource = [],
  resolve?: (name: string) => StorageRecordIndex,
  matches?: (index: StorageRecordIndex, record: StorageRecord, predicate: StoragePredicate) => boolean,
): Json | undefined => {
  const descriptor = queryField(index, name);
  if (descriptor.cases) {
    if (!matches) throw new Error("Conditional field needs a predicate evaluator");
    const selected = descriptor.cases.find((entry) => matches(index, record, entry.when));
    return typedFieldValue(
      { value: selected ? selected.value : (descriptor.otherwise ?? null) },
      { path: ["value"], type: descriptor.type },
    );
  }
  if (descriptor.lookup) return lookupValue(index, record, name, identities, records, resolve, matches);
  if (index.identity?.shorthandField === name) return recordQueryIdentity(index, record, identities)?.shorthand;
  if (index.identity?.aliasesField === name) return recordQueryIdentity(index, record, identities)?.aliases ?? [];
  if (index.hierarchy?.breadcrumbField === name)
    return breadcrumbValue(index, record, name, identities, records, resolve, matches);
  return typedFieldValue(indexedRecordValue(index, record), queryField(index, name), record.recordId, (field) =>
    recordQueryValue(index, record, field, identities, records, resolve, matches),
  );
};

const lookupValue = (
  ...[index, record, name, identities, records = [], resolve, matches]: Parameters<typeof recordQueryValue>
): Json | undefined => {
  const descriptor = queryField(index, name);
  if (!descriptor.lookup) return undefined;
  if (!resolve) throw new Error("Related field needs installed indexes");
  const lookup = descriptor.lookup;
  const target = resolve(lookup.index);
  const joins = lookup.on.map((join) => ({
    ...join,
    value: recordQueryValue(index, record, join.sourceField, identities, records, resolve, matches),
  }));
  const selected = firstMatching(records, relatedRecords(records, target, joins, identities), (candidate) =>
    joins.every((join) => {
      const left = join.value;
      const right = recordQueryValue(target, candidate, join.relatedField, identities, records, resolve, matches);
      if (left == null || right == null) return false;
      if (join.op === "contains") return Array.isArray(left) && left.includes(right);
      if (join.op === "containedBy") return Array.isArray(right) && right.includes(left);
      return canonicalJson(left) === canonicalJson(right);
    }),
  );
  return selected ? recordQueryValue(target, selected, lookup.field, identities, records, resolve, matches) : undefined;
};

const breadcrumbValue = (
  ...[index, record, , identities, records = [], resolve, matches]: Parameters<typeof recordQueryValue>
): Json | undefined => {
  if (!index.hierarchy) return undefined;

  const labels: string[] = [];
  const visited = new Set<string>();
  let current: StorageRecord | undefined = record;
  while (current && !visited.has(current.recordId)) {
    visited.add(current.recordId);
    const label = recordQueryValue(index, current, index.hierarchy.labelField, identities, records, resolve, matches);
    if (typeof label === "string") labels.push(label);
    const parent = recordQueryValue(index, current, index.hierarchy.parentField, identities, records, resolve, matches);
    if (parent == null) break;
    const id = index.hierarchy.idField;
    current = firstMatching(
      records,
      relatedRecords(records, index, [{ relatedField: id, value: parent }], identities),
      (candidate) => recordQueryValue(index, candidate, id, identities, records, resolve, matches) === parent,
    );
  }
  return labels.length ? labels.reverse().join(index.hierarchy.separator) : undefined;
};
