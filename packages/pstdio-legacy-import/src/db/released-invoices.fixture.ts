import { rename } from "node:fs/promises";
import { join } from "node:path";
import { editResourceDocument } from "pst-sync/records";
import { createTextLogOwnerFixture } from "./log-owner-upgrade.fixture";
import { scaleRow, seedScaleRecords } from "./records-scale.fixture";

// The final generated migration in each distinct journal shipped through 0.53.
export const journals = [
  ["0.46.0", "0.46", 2],
  ["0.47.0", "0.46", 4],
  ["0.48.0", "0.46", 9],
  ["0.49.0–0.51.0", "0.49", 1],
  ["0.52.0–0.53.0", "0.49", 4],
] as const;
type Source = Awaited<ReturnType<typeof createTextLogOwnerFixture>>;

const releasedRow = async (n: number, resource: boolean) => {
  const row = scaleRow(n);
  const recordId = JSON.stringify(["project", "p", "collection", "invoice", row.id]);
  if (resource) {
    const res = await editResourceDocument([], { recordId, replace: row }, true);
    return {
      id: recordId,
      doc: JSON.stringify(["resource", recordId]),
      state: Buffer.from(res.checkpoint!).toString("base64"),
      value: res.record.value,
      revision: res.record.revision,
      deleted: false,
    };
  }
  const deleted = n % 100 === 0;
  const state = JSON.stringify({
    recordId,
    value: deleted ? null : { value: row },
    lifetime: "initial",
    deleted,
    stamps: {},
  });
  return { id: recordId, state, value: deleted ? null : row, revision: "rev", deleted };
};

// 0.46 used one Yjs resource per record. 0.47 and 0.48 kept ordered bodies
// alongside the query projection. Both representations must agree at import.
const seedEarlyRows = async ({ pglite }: Source, count: number, resource: boolean) => {
  await pglite.exec(`
    INSERT INTO storage_documents(workbench_id,extension_id,document_id,state) VALUES ('p','example.notes','records',decode('0000','hex'));
    INSERT INTO storage_record_projections(workbench_id,extension_id,document_id,revision,live_count) VALUES ('p','example.notes','records',1,${resource ? count : count * 0.99});
    ${resource ? "" : "INSERT INTO storage_ordered_owners(workbench_id,extension_id,epoch) VALUES ('p','example.notes','local:p');"}`);
  for (let i = 0; i < count; i += 1000) {
    const rows = [];
    for (let n = i; n < Math.min(i + 1000, count); n++) rows.push(await releasedRow(n, resource));
    const payload = JSON.stringify(rows);
    await pglite.query(
      `INSERT INTO storage_current_records(workbench_id,extension_id,record_id,deleted,value,revision${resource ? "" : ",record_lifetime"})
      SELECT 'p','example.notes',r.id,r.deleted,r.value,r.revision${resource ? "" : ",'initial'"} FROM jsonb_to_recordset($1::jsonb) AS r(id text,deleted boolean,value jsonb,revision text)`,
      [payload],
    );
    await pglite.query(
      resource
        ? `INSERT INTO storage_documents(workbench_id,extension_id,document_id,state)
       SELECT 'p','example.notes',r.doc,decode(r.state,'base64') FROM jsonb_to_recordset($1::jsonb) AS r(doc text,state text)`
        : `INSERT INTO storage_ordered_records(workbench_id,extension_id,record_id,state)
       SELECT 'p','example.notes',r.id,convert_to(r.state,'UTF8') FROM jsonb_to_recordset($1::jsonb) AS r(id text,state text)`,
      [payload],
    );
  }
};

export const seedReleasedInvoices = async (
  home: string,
  [version, baseline, idx]: (typeof journals)[number],
  count: number,
) => {
  if (!Number.isSafeInteger(count) || count <= 0 || count % 100) throw new Error("Expected complete invoice batches");
  const source = await createTextLogOwnerFixture(home, idx, baseline);
  try {
    const table = baseline === "0.46" ? "installed_extension_sources" : "extensions";
    await source.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Records','PS',now(),now());
      INSERT INTO ${table}(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
      VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());`);
    if (baseline === "0.49") {
      await source.pglite.exec(
        "INSERT INTO owners(project_id,extension_id,epoch) VALUES ('p','example.notes','local:p')",
      );
      await seedScaleRecords(source, count);
    } else await seedEarlyRows(source, count, version === "0.46.0");
  } finally {
    await source.close();
  }
  await rename(source.path, join(home, "pstdio.db"));
};
