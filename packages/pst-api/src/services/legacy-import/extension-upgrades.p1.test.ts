import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createDb } from "pst-db";
import { prepareExtensionRevision, stopExtensionPreparation } from "pst-extensions";
import { openStore } from "pstdio-records";
import { convertSqliteHome, stageSqliteRecords } from "./preferences";
import { fixture, owner } from "./records.fixture";

const prepare = async (root: string, name: string, kind: string) => {
  const source = join(root, name);
  await mkdir(source);
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({
      name: "notes",
      publisher: "example",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  const storage = {
    kinds: { [kind]: { upgrade: { prefix: "ticket:" }, text: ["/title"] }, note: { text: ["/title", "/body"] } },
  };
  await writeFile(join(source, "extension.ts"), `export default ${JSON.stringify({ storage })}`);
  const preparedRevision = await prepareExtensionRevision(source, { extensionApiMode: recordsExtensionApi });
  await writeFile(join(source, "extension.ts"), "throw Error('must not reimport working source')");
  return { installedSourcePath: `/${name}`, preparedRevision };
};

test("a prepared extension upgrade follows each project's installed source, even for the same owner", async () => {
  const root = await mkdtemp(join(tmpdir(), "upgrade-installations-"));
  const home = join(root, "home");
  const previous = process.env.PSTDIO_HOME;
  process.env.PSTDIO_HOME = join(root, "preparation");
  try {
    await mkdir(home);
    await fixture(home, false, false, 0);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('q','Second','Q',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('other','second','example.notes','Notes','local_path','/second',now(),now()),
        ('unrelated','different','other.app','Different','local_path','/unrelated',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','unrelated',true,now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('q','other',true,now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','other',false,now(),now());
      INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('q','example.notes',false,0);
      INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
      SELECT id,'ticket:42',false,'{"title":"Imported"}'::jsonb,'initial','revision','{"order":[],"stamps":[],"body":{"keys":["value"],"extra":{},"nativeLifetimes":{}}}'
      FROM owners WHERE extension_id='example.notes';
   `);
    } finally {
      await db.close();
    }
    const notes = await prepare(root, "notes", "task");
    const second = await prepare(root, "second", "item");
    const input = { home, deviceId: "device", release: "0.53.0", projects: [], extensionUpgrades: [second, notes] };
    await expect(stageSqliteRecords({ ...input, extensionUpgrades: [second] })).rejects.toThrow(
      "No prepared upgrade for the project's installed source",
    );
    await expect(
      stageSqliteRecords({ ...input, extensionUpgrades: [{ ...notes, installedSourcePath: "/missing" }] }),
    ).rejects.toThrow("not installed in a project");
    await expect(stageSqliteRecords({ ...input, extensionUpgrades: [notes, notes] })).rejects.toThrow("Duplicate");
    await expect(
      convertSqliteHome({ ...input, extensionUpgrades: [{ ...notes, installedSourcePath: "/unrelated" }] }),
    ).rejects.toThrow("Extension upgrade owner mismatch");
    await expect(
      convertSqliteHome({ ...input, declarations: [{ extensionId: owner, projectId: "p", kinds: {} }] }),
    ).rejects.toThrow("only prepared");
    expect(await Bun.file(join(home, "app.db")).exists()).toBe(false);
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).writes).toBe(0);
    for (const [project, kind] of [
      ["p", "task"],
      ["q", "item"],
    ] as const) {
      const store = openStore({ path: join(home, "upgrade/staged/records", project, "project.db"), schema: {} });
      try {
        const row = store.get(`${owner}:ticket:42`);
        expect(row?.kind).toBe(`${owner}/${kind}`);
        expect(row?.texts?.["/title"]).toBeDefined();
        expect(row?.val.title).toBe("Imported");
      } finally {
        store.close();
      }
    }
    await convertSqliteHome(input);
    expect(await Bun.file(join(home, "app.db")).exists()).toBe(true);
    const reopened = openStore({ path: join(home, "records", "q", "project.db"), schema: {} });
    try {
      expect(reopened.get(`${owner}:ticket:42`)?.kind).toBe(`${owner}/item`);
    } finally {
      reopened.close();
    }
  } finally {
    await stopExtensionPreparation();
    if (previous === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previous;
    await rm(root, { recursive: true, force: true });
  }
}, 30000);
