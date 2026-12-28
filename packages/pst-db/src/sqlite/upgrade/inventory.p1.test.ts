import { expect, test } from "bun:test";
import { createDb } from "../../db/connection.pglite";
import { compareInventory, inventoryHome } from "./inventory";

test("the inventory detects equal-size changes to owners, numbers, sync state, private history and referenced files", async () => {
  const source = await createDb({ path: ":memory:" });
  try {
    const pg = source.pglite;
    await pg.exec(`
 INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P',now(),now());
 INSERT INTO owners(project_id,extension_id) VALUES('p','example.records');
 INSERT INTO resource_numbers(project_id,shorthand,resource_id,extension_id,kind,prefix,value,current)
 VALUES('p','P-42','r','example.records','task','P',42,true);
 INSERT INTO history_rows(owner_id,device_id,kind,record_id,value)
 SELECT id,'laptop','sessions','s','{"title":"keep"}' FROM owners WHERE extension_id='example.records';
 INSERT INTO records(owner_id,record_id,deleted,value,asset,revision)
 SELECT id,'r',false,'{"title":"row"}','{"sha256":"${"a".repeat(64)}","byteLength":4,"mediaType":"text/plain"}','revision'
 FROM owners WHERE extension_id='example.records';
 INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
 SELECT id,'op','fingerprint',decode('0001','hex') FROM owners WHERE extension_id='example.records';`);
    const verify = async (owner: { workbenchId: string; extensionId: string }, asset: { byteLength: number }) => {
      expect(owner.workbenchId).toBe("p");
      expect(asset.byteLength).toBe(4);
    };
    const before = await inventoryHome(pg, verify);
    expect(before.pending).toBe(1);
    expect(before.assets).toBe(1);
    expect(before.tables.history_rows?.rows).toBe(1);
    expect(before.tables.resource_numbers?.rows).toBe(1);
    compareInventory(before, await inventoryHome(pg, verify));
    await expect(
      inventoryHome(pg, async () => {
        throw Error("asset mismatch");
      }),
    ).rejects.toThrow("asset mismatch");
    for (const [table, change] of [
      ["operations", "envelope=decode('0002','hex')"],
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
