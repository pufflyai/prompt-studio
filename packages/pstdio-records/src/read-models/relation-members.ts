import { modelMemberTable } from "./membership-layout";
import { fenceModelRelations } from "./relation-fence";
import { modelTable } from "./sql";
import type { ModelStatements } from "./statements";

// The head excludes unpublished attempts and stale postings awaiting collection.
// Keep the row lookup last so both reads start at (field, token), even for a sparse graph.
export const memberRows = (
  model: string,
) => `FROM (SELECT field,token,item,attempt FROM ${modelMemberTable(model)}) AS m
  CROSS JOIN rm_member_heads AS h ON h.model=? AND h.item=m.item AND h.attempt=m.attempt
  CROSS JOIN ${modelTable(model)} ON ${modelTable(model)}.item=m.item
  WHERE m.field=? AND m.token=?`;

export const linkedRows = (statements: ModelStatements, model: string, field: string, token: string, cursor: string) =>
  statements.indexed(`SELECT m.item ${memberRows(model)} AND m.item>? ORDER BY m.item LIMIT ?`, [
    model,
    field,
    token,
    cursor,
    500,
  ]) as { item: string }[];

// Queue both the old and new posting sets in the same transaction as the head swap.
// A change to a related status matters even when the list of links is unchanged.
export const invalidateMemberLinks = (statements: ModelStatements, model: string, item: string, attempt: string) => {
  const edges = statements.get("SELECT model,relation,target_field FROM rm_related WHERE target=?").all(model) as {
    model: string;
    relation: string;
    target_field: string;
  }[];
  for (const edge of edges) {
    const changed = statements
      .get(`INSERT INTO rm_related_work(model,relation,key,version,cursor)
      SELECT ?,?,token,1,'' FROM ${modelMemberTable(model)} INDEXED BY rm_member_attempt_${model}
      WHERE attempt=? AND field=? AND item=?
      ON CONFLICT(model,relation,key) DO UPDATE SET version=version+1,cursor=''`)
      .run(edge.model, edge.relation, attempt, edge.target_field, item);
    if (changed.changes) fenceModelRelations(statements, edge.model);
  }
};
