import { sql } from "drizzle-orm";
import type { DbClient } from "./connection.pglite";

// On a 0.46 clone the converter reads live, ordinary records from the current
// projection. It uses resource files for deleted bodies and pending history.
// Skip materializing disposable files only for complete local projections, after
// the unmodified source documents have been archived. Native fields arrived later.
export const settledResourceOwners = async (db: DbClient) => {
  const { rows } = await db.execute<{ workbench_id: string; extension_id: string }>(sql`
    WITH resources AS (
      SELECT workbench_id,extension_id,document_id FROM storage_documents WHERE document_id<>'records'
    ), projected AS (
      SELECT workbench_id,extension_id,'["resource",'||to_json(record_id)::text||']' AS document_id,deleted
      FROM storage_current_records
    ), matching AS (
      SELECT workbench_id,extension_id,count(*) AS live FROM resources r
      FULL JOIN projected p USING(workbench_id,extension_id,document_id)
      GROUP BY workbench_id,extension_id
      HAVING bool_and(r.document_id IS NOT NULL AND p.document_id IS NOT NULL AND NOT p.deleted)
    )
    SELECT m.workbench_id,m.extension_id FROM matching m
    JOIN storage_documents d USING(workbench_id,extension_id)
    JOIN storage_record_projections v USING(workbench_id,extension_id,document_id)
    WHERE d.document_id='records' AND m.extension_id<>'pstdio' AND v.live_count=m.live
    AND NOT EXISTS (SELECT 1 FROM storage_record_sync s WHERE s.workbench_id=m.workbench_id AND s.extension_id=m.extension_id)
    AND NOT EXISTS (SELECT 1 FROM storage_record_outbox q WHERE q.workbench_id=m.workbench_id AND q.extension_id=m.extension_id)
    AND NOT EXISTS (SELECT 1 FROM storage_document_updates u WHERE u.workbench_id=m.workbench_id AND u.extension_id=m.extension_id)
    AND NOT EXISTS (SELECT 1 FROM storage_document_operations o WHERE o.workbench_id=m.workbench_id AND o.extension_id=m.extension_id)`);
  return rows;
};
