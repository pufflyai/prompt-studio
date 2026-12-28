import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileOrderedGroup } from "pst-sync/records";
import { createDb } from "../../db/connection.pglite";
import { compareInventory, inventoryHome } from "./inventory";

test("the inventory detects equal-size changes to owners, numbers, sync state, private history and referenced files", async () => {
  const source = await createDb({ path: ":memory:" });
  try {
    const pg = source.pglite;
    const asset = { sha256: "b".repeat(64), mediaType: "text/plain", byteLength: 4 };
    const operation = await compileOrderedGroup({ operationId: "op", edits: [{ recordId: "r", asset }] }, new Map());
    await pg.exec(`
 INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P',now(),now());
 INSERT INTO owners(project_id,extension_id) VALUES('p','example.records');
 INSERT INTO resource_numbers(project_id,shorthand,resource_id,extension_id,kind,prefix,value,current)
 VALUES('p','P-42','r','example.records','task','P',42,true);
 INSERT INTO history_rows(owner_id,device_id,kind,record_id,value)
 SELECT id,'laptop','sessions','s','{"title":"keep"}' FROM owners WHERE extension_id='example.records';
 INSERT INTO records(owner_id,record_id,deleted,value,asset,revision)
 SELECT id,'r',true,'{"title":"row"}','{"sha256":"${"a".repeat(64)}","byteLength":4,"mediaType":"text/plain"}','revision'
 FROM owners WHERE extension_id='example.records';
 INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
 SELECT id,'op','fingerprint',decode('${Buffer.from(JSON.stringify(operation)).toString("hex")}','hex') FROM owners WHERE extension_id='example.records';`);
    const verify = async (owner: { workbenchId: string; extensionId: string }, asset: { byteLength: number }) => {
      expect(owner.workbenchId).toBe("p");
      expect(asset.byteLength).toBe(4);
    };
    const before = await inventoryHome(pg, verify);
    expect(before.pending).toBe(1);
    expect(before.assets).toBe(2);
    expect(before.tables.history_rows?.rows).toBe(1);
    expect(before.tables.resource_numbers?.rows).toBe(1);
    compareInventory(before, await inventoryHome(pg, verify));
    await expect(
      inventoryHome(pg, async () => {
        throw Error("asset mismatch");
      }),
    ).rejects.toThrow("asset mismatch");
    await pg.exec("SELECT setval('owners_id_seq',500)");
    const reset = await inventoryHome(pg, verify);
    expect(() => compareInventory(before, reset)).toThrow("sequence");
    await pg.exec("ALTER TABLE records DROP CONSTRAINT records_owner_id_owners_id_fk");
    const dropped = await inventoryHome(pg, verify);
    expect(() => compareInventory(reset, dropped)).toThrow("constraint");
    await pg.exec("ALTER TABLE operations ALTER COLUMN local_sequence DROP DEFAULT");
    const noDefault = await inventoryHome(pg, verify);
    expect(() => compareInventory(dropped, noDefault)).toThrow("constraint");
    for (const [table, change] of [
      ["operations", "delivered=true"],
      ["resource_numbers", "value=43"],
      ["history_rows", 'value=\'{"title":"lost"}\''],
      ["owners", "extension_id='example.changed'"],
    ] as const) {
      const previous = await inventoryHome(pg, verify);
      await pg.exec(`UPDATE ${table} SET ${change}`);
      const next = await inventoryHome(pg, verify);
      expect(() => compareInventory(previous, next)).toThrow(table);
    }
  } finally {
    await source.close();
  }
}, 30000);

test("inventory reads the relocated copy of a core file and refuses corrupt or escaping paths", async () => {
  const source = await createDb({ path: ":memory:" });
  const root = await mkdtemp(join(tmpdir(), "storage-"));
  const original = join(root, "original");
  const target = join(root, "copied");
  const check = () => inventoryHome(source.pglite, async () => {}, { original, restored: target });
  try {
    await Bun.write(join(target, "item"), "data");
    const hash = createHash("sha256").update("data").digest("hex");
    await source.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P',now(),now())",
    );
    await source.pglite.query(
      "INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at) VALUES ('id','p','item','text',$1,4,$2,now(),now())",
      [join(original, "item"), hash],
    );
    await check();
    await writeFile(join(target, "item"), "lost");
    await expect(check()).rejects.toThrow("file mismatch");
    await source.pglite.query("UPDATE files SET storage_path=$1", [join(root, "outside")]);
    await expect(check()).rejects.toThrow("outside");
  } finally {
    await source.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
