import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createTextLogOwnerFixture } from "./log-owner-upgrade.fixture";
import { settledResourceOwners } from "./settled-resource-owners";

test("only complete local 0.46 projections can retire their temporary resource files early", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-released-documents-"));
  try {
    const source = await createTextLogOwnerFixture(home, 2);
    try {
      const { pglite, db } = source;
      const owner = { workbench_id: "p", extension_id: "example.notes" };
      await pglite.exec(`
        INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Records','PS',now(),now());
        INSERT INTO storage_documents(workbench_id,extension_id,document_id,state) VALUES
          ('p','example.notes','records',decode('0000','hex')),('p','example.notes','["resource","r"]',decode('0000','hex'));
        INSERT INTO storage_record_projections(workbench_id,extension_id,document_id,revision,live_count) VALUES ('p','example.notes','records',1,1);
        INSERT INTO storage_current_records(workbench_id,extension_id,record_id,deleted,value,revision) VALUES ('p','example.notes','r',false,'{}','1');`);
      expect(await settledResourceOwners(db)).toEqual([owner]);
      for (const sql of [
        "UPDATE storage_current_records SET deleted=true",
        "UPDATE storage_current_records SET record_id='missing'",
        "UPDATE storage_record_projections SET live_count=0",
        "DELETE FROM storage_documents WHERE document_id<>'records'",
        "INSERT INTO storage_documents(workbench_id,extension_id,document_id,state) VALUES ('p','example.notes','another',decode('0000','hex'))",
        "INSERT INTO storage_record_sync(workbench_id,extension_id,joined) VALUES ('p','example.notes',true)",
        "INSERT INTO storage_record_sync(workbench_id,extension_id,joined) VALUES ('p','example.notes',false); INSERT INTO storage_record_outbox(workbench_id,extension_id,frame) VALUES ('p','example.notes',decode('ff','hex'))",
        "INSERT INTO storage_document_updates VALUES ('p','example.notes','records',1,decode('0000','hex'))",
      ]) {
        await pglite.exec(`BEGIN; ${sql}`);
        try {
          expect(await settledResourceOwners(db), sql).toEqual([]);
        } finally {
          await pglite.exec("ROLLBACK");
        }
      }
      expect(await settledResourceOwners(db)).toEqual([owner]);
    } finally {
      await source.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 20000);
