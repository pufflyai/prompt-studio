import { createHash } from "node:crypto";
import type { Transaction } from "@electric-sql/pglite";

export async function catalogState(tx: Transaction) {
  const definitions = await tx.query(`
 SELECT conrelid::regclass::text AS relation,conname AS name,pg_get_constraintdef(oid) AS definition
 FROM pg_constraint WHERE connamespace='public'::regnamespace
 UNION ALL SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
 UNION ALL SELECT t.relname, a.attname, jsonb_build_array(
    format_type(a.atttypid,a.atttypmod),a.attnotnull,a.attidentity,a.attgenerated,pg_get_expr(d.adbin,d.adrelid))::text
 FROM pg_class t JOIN pg_attribute a ON a.attrelid=t.oid
 LEFT JOIN pg_attrdef d ON d.adrelid=t.oid AND d.adnum=a.attnum
 WHERE t.relnamespace='public'::regnamespace AND t.relkind IN ('r','p') AND a.attnum>0 AND NOT a.attisdropped
 ORDER BY 1,2,3`);
  const constraints = createHash("sha256").update(JSON.stringify(definitions.rows)).digest("hex");
  const names = await tx.query<{
    sequencename: string;
  }>(`SELECT sequencename, data_type::text,start_value::text,min_value::text,max_value::text,increment_by::text,cycle,cache_size::text
 FROM pg_sequences WHERE schemaname='public' ORDER BY sequencename`);
  const hash = createHash("sha256");
  for (const sequence of names.rows) {
    const name = sequence.sequencename.replaceAll('"', '""');
    const state = await tx.query(`SELECT last_value::text,is_called FROM public."${name}"`);
    hash.update(JSON.stringify([sequence, state.rows]));
  }
  return { constraints, sequences: hash.digest("hex") };
}
