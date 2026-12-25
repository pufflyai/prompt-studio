import { ReadModelError } from "./errors";
import { modelTable } from "./sql";
import type { CompiledModel, ModelOrder, ModelPlan, ModelPredicate } from "./types";
import { modelHash } from "./values";

export const modelMemberTable = (model: string) => modelTable(model).replace("rm_rows_", "rm_members_");

export const modelOverlapFields = (where?: ModelPredicate): string[] => {
  if (!where) return [];
  if ("all" in where || "any" in where)
    return [...new Set(("all" in where ? where.all : where.any).flatMap(modelOverlapFields))].sort();
  return "field" in where && (where.op === "overlaps" || where.op === "containsAll") ? [where.field] : [];
};

/** An overlap occurrence cannot authorize other, unimplemented operations on the same file field. */
export const onlyModelMemberUses = (where: ModelPredicate | undefined, field: string, positive = true): boolean => {
  if (!where) return true;
  if ("all" in where || "any" in where)
    return ("all" in where ? where.all : where.any).every((child) => onlyModelMemberUses(child, field, positive));
  if ("not" in where) return onlyModelMemberUses(where.not, field, false);
  return (
    !("field" in where) ||
    where.field !== field ||
    (positive && (where.op === "overlaps" || where.op === "containsAll"))
  );
};

interface RangeUses {
  fanouts: number;
  postings: number;
}
const combineUses = (union: boolean, left: number, right: number) => (union ? Math.max(left, right) : left + right);
const memberRangeUses = (where: ModelPredicate): RangeUses => {
  if ("any" in where || "all" in where) {
    const union = "any" in where;
    const uses = { fanouts: 0, postings: 0 };
    for (const child of union ? where.any : where.all) {
      const next = memberRangeUses(child);
      uses.fanouts = combineUses(union, uses.fanouts, next.fanouts);
      uses.postings = combineUses(union, uses.postings, next.postings);
    }
    if (!union && (uses.postings > 1 || (uses.postings && uses.fanouts > 1)))
      throw new ReadModelError("model_shape_unsupported", "This membership conjunction has no admitted posting layout");
    return uses;
  }
  // An intersection occupies one posting stream. One scalar membership may
  // still partition that stream into disjoint equality seeks.
  const op = "field" in where ? where.op : undefined;
  return {
    fanouts: Number(op === "in" || op === "overlaps"),
    postings: Number(op === "overlaps" || op === "containsAll"),
  };
};

/** One positive fan-out drives each member branch; independent OR lanes remain supported. */
export const validateModelMemberConjunctions = (where?: ModelPredicate) => {
  if (where) memberRangeUses(where);
};

/** These are trusted declaration branches, not request-provided predicates. */
export const declaredModelBranches = (where?: ModelPredicate): (ModelPredicate | undefined)[] => {
  if (!where) return [undefined];
  if ("any" in where) return where.any.flatMap(declaredModelBranches);
  if ("all" in where) {
    let branches: ModelPredicate[][] = [[]];
    for (const child of where.all)
      branches = branches.flatMap((prefix) =>
        declaredModelBranches(child).map((branch) => (branch ? [...prefix, branch] : prefix)),
      );
    return branches.map((all) => ({ all }));
  }
  return [where];
};

export const modelMemberOrders = (plan: ModelPlan): ModelOrder[][] => [
  [...plan.orderBy],
  [],
  ...Object.values(plan.summaries ?? {}).map((summary) =>
    (summary.groupBy ?? []).map((field) => ({ field, direction: "asc" as const })),
  ),
];

export const modelMemberIndex = (model: CompiledModel, columns: readonly string[]) =>
  `rm_member_range_${modelHash([model.id, [...columns]])}`;

/** Qualify generated column expressions without changing names inside JSON path literals. */
export const memberColumns = (sql: string, table: string) =>
  sql
    .split(/('(?:[^']|'')*')/)
    .map((part, index) => (index % 2 ? part : part.replaceAll(/(?<![.\w])\b(data|tie|item)\b/g, `${table}.$1`)))
    .join("");
