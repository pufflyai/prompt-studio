import type { SQLQueryBindings } from "bun:sqlite";
import type { StorageOwner } from "pst-sync";
import type { Json, StoragePredicate, StorageRecordIndex, StorageRelatedSelection } from "pst-sync-contracts";
import {
  projectionBytesTag,
  projectionFoldedTag,
  projectionKey,
  projectionStringBytes,
  projectionStringTag,
  projectionSubstringBytes,
} from "./record-projection-codec";

function prefixEnd(prefix: string) {
  const chars = Array.from(prefix);
  while (chars.length) {
    const code = chars.pop()!.codePointAt(0)!;
    if (code < 0x10ffff) return chars.join("") + String.fromCodePoint(code === 0xd7ff ? 0xe000 : code + 1);
  }
}

export function scope(owner: StorageOwner, index: StorageRecordIndex, after?: string, params: SQLQueryBindings[] = []) {
  const bind = (v: SQLQueryBindings) => `?${params.push(v)}`;
  let where = `owner_id=(SELECT id FROM owners WHERE project_id=${bind(owner.workbenchId)} AND extension_id=${bind(owner.extensionId)}) AND revision IS NOT NULL AND NOT deleted`;
  if (index.prefix) {
    const prefixes = [index.prefix, ...(index.legacyRecordPrefix ? [index.legacyRecordPrefix] : [])];
    const ranges = prefixes.map((prefix) => {
      const end = prefixEnd(prefix);
      const start = `record_id>=${bind(prefix)}`;
      return end ? `(${start} AND record_id<${bind(end)})` : start;
    });
    where += ` AND (${ranges.join(" OR ")})`;
    if (index.legacyRecordPrefix) {
      const legacy = bind(index.legacyRecordPrefix);
      where += ` AND (instr(records.record_id,${legacy})=1 OR NOT EXISTS(SELECT 1 FROM records old WHERE old.owner_id=records.owner_id AND old.record_id=${legacy}||substr(records.record_id,length(${bind(index.prefix)})+1) AND old.revision IS NOT NULL AND NOT old.deleted))`;
    }
  }
  if (after !== undefined) where += ` AND record_id>${bind(after)}`;
  return { where, params };
}

type Cursor = { recordId: string; values: Json[] };
function parameter(value: Json) {
  if (typeof value === "string") return projectionStringBytes(value);
  if (typeof value === "boolean") return Number(value);
  return typeof value === "number" ? value : null;
}

function filterSql(
  index: StorageRecordIndex,
  bind: (v: SQLQueryBindings) => string,
  related: (selection: StorageRelatedSelection) => string | undefined,
  where?: StoragePredicate,
) {
  let usesNumbers = false;
  function predicate(condition?: StoragePredicate): string | undefined {
    if (!condition) return "1";
    if ("exists" in condition) return related(condition.exists);
    if ("not" in condition) {
      const child = predicate(condition.not);
      return child ? `NOT (${child})` : undefined;
    }
    if ("all" in condition) return group(condition.all, " AND ", "1");
    if ("any" in condition) return group(condition.any, " OR ", "0");
    return compare(condition);
  }
  function group(children: StoragePredicate[], separator: string, empty: string) {
    if (!children.length) return empty;
    const parts = children.map(predicate);
    if (parts.every(Boolean)) return `(${parts.join(separator)})`;
  }
  function numberMatch(condition: Extract<StoragePredicate, { field: string }>, aliases: boolean) {
    // The shared evaluator resolves conditional and lookup fields before
    // substituting the current resource number, even on an identity field.
    const descriptor = index.fields[condition.field];
    if (descriptor?.cases || descriptor?.lookup) return;
    // Match the live number in the membership check. Never trust a stale
    // value stored under the same name in the extension record.
    usesNumbers = true;
    if (aliases) {
      const values =
        "(SELECT json_group_array(a.shorthand) FROM resource_numbers a WHERE a.alias AND a.project_id=n.project_id AND a.resource_id=n.resource_id)";
      return `storage_matches(${values},${bind(JSON.stringify(["array", condition, true]))})`;
    }
    const comparison = compareScalar(condition, "lower(hex(n.shorthand))");
    if (comparison) return comparison;
    const shared = `storage_matches(json_quote(n.shorthand),${bind(JSON.stringify(["string", condition]))})`;
    if ((condition.op === "contains" || condition.op === "textContains") && typeof condition.value === "string") {
      // SQLite lower() is ASCII-only. Preserve shared case folding on Unicode prefixes.
      const needle = bind(Buffer.from(projectionSubstringBytes(condition.value.toLowerCase()), "hex"));
      return `CASE WHEN length(n.shorthand)=length(CAST(n.shorthand AS BLOB)) THEN instr(CAST(lower(n.shorthand) AS BLOB),${needle})>0 ELSE ${shared} END`;
    }
    return shared;
  }
  function compare(condition: StoragePredicate): string | undefined {
    if (!("field" in condition)) return;
    if (index.identity?.aliasesField === condition.field) return numberMatch(condition, true);
    if (index.identity?.shorthandField === condition.field) return numberMatch(condition, false);
    const projection = projectedField(index, condition.field, bind);
    if (!projection) return;
    const { source, path, f } = projection;
    if (condition.op === "hasKey") {
      const key = bind(projectionKey(String(condition.value)));
      // Encoded strings use reserved keys. A user key with that prefix is escaped.
      return `EXISTS(SELECT 1 FROM json_each(${source},${path}) AS member WHERE member.key IS ${key})`;
    }
    if (
      f.type === "string" &&
      (condition.op === "contains" || condition.op === "textContains" || condition.op === "equalsIgnoreCase")
    ) {
      if (typeof condition.value !== "string") return "0";
      return stringMatch(projection, condition.value, condition.op === "equalsIgnoreCase");
    }
    if (
      f.type === "array" ||
      f.type === "object" ||
      ["empty", "notEmpty", "exists", "missing", "textContains"].includes(condition.op)
    ) {
      return `storage_matches(${source}->${path},${bind(JSON.stringify([f.type, condition]))})`;
    }
    return compareScalar(condition, scalarExpression(projection, bind, "value"));
  }
  function stringMatch({ source, path, base }: Projection, value: string, exact: boolean) {
    const folded = bind(`${base}.${JSON.stringify(projectionFoldedTag)}`);
    // Match actual bytes, as adjacent hex nibbles can form a false match.
    const bytes = `CASE json_type(${source},${path}) WHEN 'text' THEN CAST(lower(json_extract(${source},${path})) AS BLOB) WHEN 'object' THEN unhex(json_extract(${source},${folded})) END`;
    const needle = bind(Buffer.from(projectionSubstringBytes(value.toLowerCase()), "hex"));
    const match = exact ? `${bytes}=${needle}` : `instr(${bytes},${needle})>0`;
    return `coalesce(${match},0)`;
  }
  function compareScalar(condition: Extract<StoragePredicate, { field: string }>, key: string) {
    if (condition.op === "gt" || condition.op === "gte" || condition.op === "lt" || condition.op === "lte") {
      const operator = { gt: ">", gte: ">=", lt: "<", lte: "<=" }[condition.op];
      return `coalesce(${key} ${operator} ${bind(parameter(condition.value))},0)`;
    }
    if (condition.op === "eq" || condition.op === "ne")
      return key + (condition.op === "eq" ? " IS " : " IS NOT ") + bind(parameter(condition.value));
    if (condition.op === "in" || condition.op === "notIn") {
      const values = bind(JSON.stringify(condition.value.map(parameter)));
      return (
        (condition.op === "notIn" ? "NOT " : "") +
        "EXISTS(SELECT 1 FROM json_each(" +
        values +
        ") AS chosen WHERE chosen.value IS " +
        key +
        ")"
      );
    }
  }
  return { filter: predicate(where), usesNumbers };
}
function projectedField(index: StorageRecordIndex, name: string, bind: (v: SQLQueryBindings) => string) {
  if (
    name === index.hierarchy?.breadcrumbField ||
    name === index.identity?.aliasesField ||
    name === index.identity?.shorthandField
  )
    return;
  const f = index.fields[name];
  if (!f?.path || f.lookup || f.cases || f.format || f.expression) return;

  const keys = (f.derive ? [index.name, name] : f.path).map(projectionKey);
  if (keys.some((key) => JSON.stringify(key).includes("\\"))) return;
  // A stored derivation is refreshed in the same transaction as the record.
  // The legacy collection namespace wraps the source value one level deeper.
  let source = "records.value";
  if (f.derive) source = "records.query_values";
  else if (index.legacyRecordPrefix)
    source = `(CASE WHEN instr(records.record_id,${bind(index.legacyRecordPrefix)})=1 THEN records.value->'value' ELSE records.value END)`;
  // A live record always has a root. Only nested lookups can miss a field.
  if (!keys.length) source = `coalesce(${source},'null')`;
  const base = `$${keys.map((key) => `.${JSON.stringify(key)}`).join("")}`;
  const path = bind(base);
  return { source, base, path, f };
}

export function joinField(index: StorageRecordIndex, name: string, params: SQLQueryBindings[]) {
  const projection = projectedField(index, name, (value) => `?${params.push(value)}`);
  if (!projection) return;
  const { source, path } = projection;
  return `${source}->${path}`;
}

export function scalarField(
  index: StorageRecordIndex,
  name: string,
  bind: (v: SQLQueryBindings) => string,
  mode: "value" | "identity" | "group",
) {
  const projection = projectedField(index, name, bind);
  if (!projection || !["number", "boolean", "string"].includes(projection.f.type)) return;
  return scalarExpression(projection, bind, mode);
}
type Projection = NonNullable<ReturnType<typeof projectedField>>;
function scalarExpression(
  { source, path, f, base }: Projection,
  bind: (v: SQLQueryBindings) => string,
  mode: "value" | "identity" | "group",
) {
  const type = `json_type(${source},${path})`;
  const value = `json_extract(${source},${path})`;
  if (f.type === "number") return `(CASE WHEN ${type} IN ('integer','real') THEN ${value} END)`;
  if (f.type === "boolean") return `(CASE WHEN ${type} IN ('true','false') THEN ${value} END)`;
  const raw = mode !== "value";
  const extra = bind(`${base}.${JSON.stringify(raw ? projectionStringTag : projectionBytesTag)}`);
  const encoded = `json_extract(${source},${extra})`;
  if (mode === "group")
    // PostgreSQL sorts JSON object keys. Group by the original UTF-16 data,
    // independent of serialization order or the derived search and sort keys.
    return `(CASE WHEN ${type}='text' THEN json_quote(${value}) WHEN ${type}='object' AND ${encoded} IS NOT NULL THEN json_object(char(1)||'s',${encoded}) END)`;
  const text = raw ? value : `lower(hex(${value}))`;
  const object = raw ? `decode_text(${encoded})` : encoded;
  return `(CASE ${type} WHEN 'text' THEN ${text} WHEN 'object' THEN ${object} END)`;
}

// A non-correlated IN subquery lets SQLite build the target keys once.
// A missing key never joins, including under NOT. Expand at most one array
// per side to avoid a Cartesian product of unbounded member lists.
function membership(
  index: StorageRecordIndex,
  target: StorageRecordIndex,
  selection: StorageRelatedSelection,
  params: SQLQueryBindings[],
  clause: string,
) {
  function side(
    table: StorageRecordIndex,
    fieldName: "sourceField" | "relatedField",
    expand: "contains" | "containedBy",
    alias: "outer_member" | "inner_member",
  ) {
    let members = "";
    const columns: string[] = [];
    for (const join of selection.on) {
      const field = join[fieldName];
      if (join.op === expand) {
        const array = joinField(table, field, params);
        if (!array || members) return;
        members = `json_each(storage_string_keys(${array})) AS ${alias}`;
        columns.push(`${alias}.value`);
      } else {
        const key = scalarField(table, field, (v) => `?${params.push(v)}`, "value");
        if (!key) return;
        columns.push(key);
      }
    }
    return { members, keys: columns.join(",") };
  }
  const left = side(index, "sourceField", "contains", "outer_member"),
    right = side(target, "relatedField", "containedBy", "inner_member");
  if (!left || !right) return;
  const from = right.members ? `records, ${right.members}` : "records";
  const test = `(${left.keys}) IN (SELECT ${right.keys} FROM ${from} WHERE ${clause})`;
  return left.members ? `EXISTS(SELECT 1 FROM ${left.members} WHERE ${test})` : `coalesce(${test},0)`;
}

// Only fixed SQL fragments and parameter numbers are interpolated. JSON keys,
// comparison values and cursors are bound, even for extension-defined paths.
export function scalarSelection(
  owner: StorageOwner,
  index: StorageRecordIndex,
  where?: StoragePredicate,
  page?: { limit: number; offset: number; after?: Cursor },
  resolve?: (name: string) => StorageRecordIndex,
  params: SQLQueryBindings[] = [],
): { clause: string; params: SQLQueryBindings[] } | undefined {
  const bind = (value: SQLQueryBindings) => `?${params.push(value)}`;
  function related(selection: StorageRelatedSelection) {
    if (!resolve || selection.every) return;
    const target = resolve(selection.index);
    const plan = scalarSelection(owner, target, selection.where, undefined, resolve, params);
    if (plan) return membership(index, target, selection, params, plan.clause);
  }
  let clause = scope(owner, index, undefined, params).where;
  const field = (name: string, raw = false) => scalarField(index, name, bind, raw ? "identity" : "value");
  const { filter, usesNumbers } = filterSql(index, bind, related, where);
  if (!filter) return;
  if (!usesNumbers) clause += ` AND (${filter})`;
  if (index.identity) {
    const id = field(index.identity.idField, true);
    if (!id) return;
    clause +=
      " AND EXISTS(SELECT 1 FROM resource_numbers n JOIN owners o ON o.project_id=n.project_id AND o.extension_id='pstdio' JOIN records core ON core.owner_id=o.id AND core.record_id=n.resource_id WHERE n.current AND core.revision IS NOT NULL AND NOT core.deleted AND n.project_id=" +
      bind(owner.workbenchId) +
      " AND n.extension_id=" +
      bind(owner.extensionId) +
      " AND n.kind=" +
      bind(index.identity.kind) +
      " AND n.resource_id=" +
      id +
      (usesNumbers ? ` AND (${filter})` : "") +
      ")";
  }
  if (!page) return { clause, params };
  const orders: string[] = [];
  let later = `record_id>${page.after ? bind(page.after.recordId) : "''"}`;
  for (const [i, sort] of [...(index.orderBy ?? []).entries()].reverse()) {
    const key = field(sort.field);
    if (!key) return;
    const desc = sort.direction === "desc";
    orders.unshift(`${key + (desc ? " DESC" : " ASC")} NULLS LAST`);
    if (!page.after) continue;
    const last = bind(parameter(page.after.values[i]!));
    later =
      "((" +
      key +
      " IS " +
      last +
      " AND " +
      later +
      ") OR (" +
      last +
      " IS NOT NULL AND (" +
      key +
      " IS NULL OR " +
      key +
      (desc ? "<" : ">") +
      last +
      ")))";
  }
  if (page.after) clause += ` AND ${later}`;
  orders.push("record_id");
  clause += ` ORDER BY ${orders.join(",")} LIMIT ${bind(page.limit + 1)} OFFSET ${bind(page.offset)}`;
  return { clause, params };
}
