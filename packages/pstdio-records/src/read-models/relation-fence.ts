import type { ModelStatements } from "./statements";

/** Profile-only dependency closure, driven by exact target/model indexes in the same source plan. */
export const modelRelationFenceSql = `WITH RECURSIVE unavailable(id) AS (
  SELECT ? UNION SELECT edge.model FROM rm_related edge JOIN unavailable ON edge.target=unavailable.id
) UPDATE rm_models SET ready=0,stamp=stamp+1,error=CASE WHEN id=? THEN error ELSE NULL END
WHERE id IN (SELECT id FROM unavailable)`;

export const fenceModelRelations = (statements: ModelStatements, model: string) =>
  statements.get(modelRelationFenceSql).run(model, model);
