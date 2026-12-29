import { type SQL, sql } from "drizzle-orm";
import type { StorageIndexField } from "pst-sync-contracts";
import { projectionStringTag } from "../../../services/extension-storage/record-projection-codec";
import { expressionLiteral, expressionObject, expressionString } from "./query-expression-values";

export const typedComputedFieldSql = (source: SQL, field: StorageIndexField) => {
  const value = sql`computed_field.value`;
  let valid = sql`jsonb_typeof(${value}) = ${expressionLiteral(field.type)}`;
  if (field.type === "string") valid = expressionString(value);
  if (field.type === "object") valid = expressionObject(value);
  if (field.type === "array")
    valid = sql`${valid} AND NOT jsonb_path_exists(${value}, ${expressionLiteral(`$[*] ? (@.type() != "string" && !exists(@.${JSON.stringify(projectionStringTag)}))`)})`;
  return sql`(SELECT CASE WHEN ${value} = 'null'::jsonb OR (${valid}) THEN ${value} ELSE NULL END
    FROM (SELECT ${source} AS value OFFSET 0) AS computed_field)`;
};
