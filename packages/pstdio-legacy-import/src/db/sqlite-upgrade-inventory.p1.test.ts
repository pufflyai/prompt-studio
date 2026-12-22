import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "./open-database";
import { changedUpgradeUnits, readSqliteUpgradeInventory } from "./sqlite-upgrade-inventory";
import { planSqliteUpgrade } from "./sqlite-upgrade-plan";

test("the upgrade inventory scans primary-key order across pages and isolates a changed owner", async () => {
  const source = await createDb({ path: ":memory:" });
  const { pglite } = source;
  try {
    await pglite.exec(`
   INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Private title','PS',now(),now());
   INSERT INTO owners(project_id,extension_id) VALUES ('p','a'), ('p','b');
   UPDATE owners SET joined=true,"after"=41,skipped=true WHERE extension_id='a';
   INSERT INTO records(owner_id,record_id,deleted,value)
    SELECT id, n::text, n=4, '{"title":"private payload"}'::jsonb FROM owners CROSS JOIN generate_series(1,70) n WHERE project_id='p' ORDER BY n DESC;
   UPDATE records SET meta='{"texts":{"/name":{},"/title":{}}}',native_sources='{"body":{}}',asset='{"sha256":"file"}' WHERE record_id='1';
   INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
    SELECT id,'pending','version','abc'::bytea FROM owners WHERE extension_id='a';
   `);
    const first = await readSqliteUpgradeInventory(pglite);
    expect(first.tables.find((t) => t.name === "records")?.count).toBe(140);
    expect(first.tables.find((t) => t.name === "documents")?.count).toBe(0);
    expect(first.owners[0]).toMatchObject({ joined: true, after: 41, skipped: true });
    expect(first.owners[1]).toMatchObject({ joined: false, after: 0, skipped: false });
    expect(first.owners).toMatchObject([
      {
        projectId: "p",
        extensionId: "a",
        live: 69,
        tombstones: 1,
        pending: 1,
        textFields: 2,
        nativeFields: 1,
        assets: 1,
      },
      { projectId: "p", extensionId: "b", live: 69, tombstones: 1, pending: 0 },
    ]);
    expect(JSON.stringify(first)).not.toContain("private payload");
    expect(JSON.stringify(first)).not.toContain("Private title");
    await pglite.exec("UPDATE records SET value=value WHERE record_id='7'");
    expect(await readSqliteUpgradeInventory(pglite)).toEqual(first);
    await pglite.exec(
      "UPDATE records SET value='{}' WHERE record_id='7' AND owner_id=(SELECT id FROM owners WHERE extension_id='a')",
    );
    const second = await readSqliteUpgradeInventory(pglite);
    expect(changedUpgradeUnits(first, second)).toEqual({ tables: ["records"], owners: [first.owners[0]!.id] });
    await pglite.exec(
      "DELETE FROM records WHERE owner_id=(SELECT id FROM owners WHERE extension_id='b'); DELETE FROM owners WHERE extension_id='b'",
    );
    expect(changedUpgradeUnits(second, await readSqliteUpgradeInventory(pglite))).toEqual({
      tables: ["owners", "records"],
      owners: [first.owners[1]!.id],
    });
    await pglite.exec('UPDATE owners SET "after"=9007199254740992');
    await expect(readSqliteUpgradeInventory(pglite)).rejects.toThrow("cursor");
  } finally {
    await source.close();
  }
});

test("an unknown source without a stable key stops planning and releases its transaction", async () => {
  const source = await createDb({ path: ":memory:" });
  try {
    await source.pglite.exec("CREATE TABLE unsupported (value text)");
    await expect(readSqliteUpgradeInventory(source.pglite)).rejects.toThrow("primary key");
    await source.pglite.exec("DROP TABLE unsupported");
  } finally {
    await source.close();
  }
});

test("the staged conversion plan survives restart and never silently accepts a changed source", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-plan-"));
  const input = { home, startedAt: 91, release: "0.53.0" };
  try {
    const source = await createDb({ path: join(home, "pstdio.db") });
    try {
      await source.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Private title','PS',now(),now())",
      );
    } finally {
      await source.close();
    }
    const first = await planSqliteUpgrade(input);
    expect(first.changed).toEqual({ tables: [], owners: [] });
    const plan = join(home, "upgrade", "plan.json");
    const saved = await readFile(plan, "utf8");
    expect(saved).not.toContain("Private title");
    expect(JSON.parse(saved).inventory.tables).toContainEqual(expect.objectContaining({ name: "projects", count: 1 }));
    expect(await planSqliteUpgrade(input)).toEqual(first);
    const clone = await createDb({ path: join(home, "backups", "sqlite-upgrade-91", "work", "pstdio.db") });
    try {
      await clone.pglite.exec("UPDATE projects SET name='updated' WHERE id='p'");
    } finally {
      await clone.close();
    }
    expect((await planSqliteUpgrade(input)).changed.tables).toEqual(["projects"]);
    expect(await readFile(plan, "utf8")).toEqual(saved);
    await writeFile(plan, "{}");
    await expect(planSqliteUpgrade(input)).rejects.toThrow("plan");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30000);
