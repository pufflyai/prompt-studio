import { createRow } from "storage-scale-fixture";
import { stableRecordColumns } from "../services/extension-storage/ordered-record-row";
import type { createDb } from "./connection.pglite";

export const scaleRow = (n: number) => createRow("small", 0, n, 3);

// Materialize settled rows in the released wire layout without timing the legacy authoring loop.
export const seedScaleRecords = async (source: Pick<Awaited<ReturnType<typeof createDb>>, "pglite">, count: number) => {
  for (let start = 0; start < count; start += 1000) {
    const rows = Array.from({ length: Math.min(count - start, 1000) }, (_, i) => {
      const n = start + i;
      const row = scaleRow(n);
      const recordId = JSON.stringify(["project", "p", "collection", "invoice", row.id]);
      const { value, meta, deleted } = stableRecordColumns({
        recordId,
        value: { value: row },
        lifetime: "initial",
        deleted: n % 100 === 0,
        stamps: {},
      });
      return { id: recordId, deleted, value, meta };
    });
    await source.pglite.query(
      `INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
     SELECT o.id,r.id,r.deleted,r.value,'initial','rev',r.meta
     FROM owners o CROSS JOIN jsonb_to_recordset($1::jsonb) AS r(id text,deleted boolean,value jsonb,meta jsonb)
     WHERE o.project_id='p' AND o.extension_id='example.notes'`,
      [JSON.stringify(rows)],
    );
  }
};
