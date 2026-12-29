import { expect } from "bun:test";
import { createDocumentStorageDBService as createLegacyStorage } from "../../legacy/services/extension-storage/document-storage";
import { createDocumentStorageDBService } from "../../services/extension-storage/document-storage";
import type { DbClient } from "../client";
import { createDb, type DbClient as LegacyClient } from "../connection.pglite";

const owner = { workbenchId: "p", extensionId: "example.records" };
const unsent = {
  operationId: "unsent",
  edits: [
    { recordId: "r", replace: { title: "pending" } },
    { recordId: "x\\y", replace: { title: "escaped" } },
  ],
};
export const retry = (db: DbClient) => checkPendingEdit(createDocumentStorageDBService(db));
export async function retryLegacy(db: LegacyClient) {
  const service = createLegacyStorage(db);
  await checkPendingEdit(service);
  await service.flushStatistics();
}

async function checkPendingEdit(
  service: ReturnType<typeof createDocumentStorageDBService> | ReturnType<typeof createLegacyStorage>,
) {
  const records = service.open({ owner }).records;
  const before = await records.read("r");
  await records.commit(unsent);
  expect(await records.read("r")).toEqual(before);
  expect(before.value).toEqual({ title: "pending" });
  expect((await records.read("x\\y")).value).toEqual({ title: "escaped" });
  expect(await records.outcome("unsent")).toMatchObject({ state: "saved-locally" });
}

export async function seed(path: string) {
  const source = await createDb({ path });
  try {
    await source.pglite.exec(`
 INSERT INTO projects(id,name,shorthand,created_at,updated_at)
 VALUES ('p','Before','P','2026-01-02T03:04:05.123456+01:00',now());
 INSERT INTO owners(project_id,extension_id,joined,epoch) VALUES('p','example.records',true,'remote');
 INSERT INTO resource_numbers(project_id,shorthand,resource_id,extension_id,kind,prefix,value,current)
 VALUES('p','P-42','r','example.records','task','P',42,true);
 INSERT INTO history_rows(owner_id,device_id,kind,record_id,value)
 SELECT id,'laptop','sessions','s','{"title":"keep"}' FROM owners WHERE extension_id='example.records';
 INSERT INTO records(owner_id,record_id,deleted,value,revision)
 SELECT o.id,'row-'||i,false,to_jsonb('123'::text),'revision' FROM owners o CROSS JOIN generate_series(1,151) i WHERE extension_id='example.records';
 SELECT setval('owners_id_seq',501,false);`);
    const service = createLegacyStorage(source.db);
    const records = service.open({ owner }).records;
    await records.commit(unsent);
    await service.flushStatistics();
    const row = (
      await source.pglite.query<{ envelope: Uint8Array }>(
        "SELECT envelope FROM operations WHERE operation_id='unsent' AND settled_epoch IS NULL",
      )
    ).rows[0]!;
    return Buffer.from(row.envelope);
  } finally {
    await source.close();
  }
}
