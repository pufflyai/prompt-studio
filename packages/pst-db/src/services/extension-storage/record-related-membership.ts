import { sql } from "drizzle-orm";
import { queryField } from "pst-sync/records";
import type { StoragePredicate, StorageRecordIndex, StorageRelatedSelection } from "pst-sync-contracts";
import { expressionArray } from "./query-expression-values";
import { predicateSql, type QuerySqlOwner, recordFieldSql, recordScopeSql } from "./record-query-sql";

const semanticField = (index: StorageRecordIndex, field: string) =>
  field === index.identity?.shorthandField ||
  field === index.identity?.aliasesField ||
  field === index.hierarchy?.breadcrumbField;

const selectedSourceValues = (where: StoragePredicate | undefined, field: string): boolean => {
  if (!where) return false;
  if ("field" in where) return where.field === field && (where.op === "eq" || where.op === "in");
  if ("all" in where) return where.all.some((part) => selectedSourceValues(part, field));
  if ("any" in where) return where.any.length > 0 && where.any.every((part) => selectedSourceValues(part, field));
  return false;
};

/** A record-local membership can build its target set once per statement.
 * Correlated EXISTS can repeatedly compare every target while fresh indexes still
 * have the empty-table statistics from installation.
 */
export const relatedMembershipSql = (
  owner: QuerySqlOwner,
  source: StorageRecordIndex,
  target: StorageRecordIndex,
  selection: StorageRelatedSelection,
  resolve: (name: string) => StorageRecordIndex,
  sourceAlias: string,
  targetAlias: string,
  negated = false,
  sourceWhere?: StoragePredicate,
) => {
  if (selection.every || selection.on.length !== 1) return;
  const [join] = selection.on;
  if (
    selectedSourceValues(sourceWhere, join.sourceField) ||
    semanticField(source, join.sourceField) ||
    semanticField(target, join.relatedField)
  )
    return;
  const sourceField = queryField(source, join.sourceField);
  const targetField = queryField(target, join.relatedField);
  // Lookup expressions can produce normalized strings with a different JSON representation.
  if (sourceField.lookup || targetField.lookup) return;
  if (selection.where && isListJoin(join.op)) {
    const [list, scalar] = join.op === "contains" ? [sourceField, targetField] : [targetField, sourceField];
    if (
      list.derive?.kind !== "stringList" ||
      scalar.type !== "string" ||
      !scalar.derive ||
      !localFilter(selection.where)
    )
      return;

    const left = recordFieldSql(source, join.sourceField, sourceAlias, resolve, owner);
    const right = recordFieldSql(target, join.relatedField, targetAlias, resolve, owner);
    const filter = predicateSql(target, selection.where, undefined, targetAlias, undefined, resolve, owner);
    const targets = sql`FROM records AS ${sql.identifier(targetAlias)}
      WHERE ${recordScopeSql(owner, target, targetAlias)} AND ${filter}`;
    // Filter before taking membership so a later duplicate key can still match.
    // Coalescing UNKNOWN to false also lets Postgres hash the uncorrelated set
    // instead of rebuilding a semi-join for each source row.
    if (join.op === "contains")
      return sql`EXISTS (SELECT 1 FROM jsonb_array_elements(${expressionArray(left)}) AS member(value)
        WHERE coalesce(member.value IN (SELECT ${right} ${targets}), false))`;
    return sql`coalesce(${left} IN (SELECT jsonb_array_elements(${expressionArray(right)}) ${targets}), false)`;
  }
  // Positive point lookups retain their correlated equality-index probe.
  if (!negated || selection.where || join.op) return;
  const sourceType = sourceField.type;
  const targetType = targetField.type;
  if (!(["string", "number", "boolean"] as string[]).includes(sourceType) || sourceType !== targetType) return;
  const left = recordFieldSql(source, join.sourceField, sourceAlias, resolve, owner);
  const right = recordFieldSql(target, join.relatedField, targetAlias, resolve, owner);
  // Exclude SQL and JSON nulls exactly as the correlated relationship predicate does.
  return sql`(${left} IS NOT NULL AND ${left} <> 'null'::jsonb AND ${left} IN (
    SELECT ${right} FROM records AS ${sql.identifier(targetAlias)}
    WHERE ${recordScopeSql(owner, target, targetAlias)}
      AND ${right} IS NOT NULL AND ${right} <> 'null'::jsonb
  ))`;
};

// Only field comparisons on the target can be lifted out of the source row.
// Expressions and nested selections can reference ancestors or scoped variables.
const localFilter = (where: StoragePredicate): boolean => {
  if ("all" in where) return where.all.every(localFilter);
  if ("any" in where) return where.any.every(localFilter);
  if ("not" in where) return localFilter(where.not);
  return "field" in where;
};

const isListJoin = (op: StorageRelatedSelection["on"][number]["op"]) => op === "contains" || op === "containedBy";
