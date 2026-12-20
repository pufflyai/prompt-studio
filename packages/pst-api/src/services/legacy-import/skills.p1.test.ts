import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createFilesStorageService } from "pst-storage";
import { createAppRecordsServices } from "../records/service";
import { readRecordSkillPage } from "../records-skills/page";
import { stageSqliteRecords } from "./preferences";

test("the project skill catalog reads the migrated files by hash, including files over a MiB", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-skills-"));
  const storageRoot = join(home, "storage");
  const storage = createFilesStorageService(storageRoot);
  const owner = { projectId: "p", ownerId: "pstdio.skill-browser" };
  const body = `# Deploy\n${"🦊東京".repeat(150_000)}`;
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    const paths: string[] = [];
    try {
      await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
    INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
      VALUES ('browser','pstdio-skill-browser','pstdio.pstdio-skill-browser','Skills','local_path','/browser',now(),now());
    INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','browser',true,now(),now());
    INSERT INTO skills(id,project_id,name,description,created_at,updated_at,deleted_at)
      VALUES ('first','p','deploy','Deploy from source',now(),now(),null),('retired','p','old','',now(),now(),now());`);
      for (const [id, path, text] of [
        ["one", "SKILL.md", body],
        ["two", "docs/info.md", "Details"],
      ] as const) {
        const data = Buffer.from(text);
        const file = storage.writeFile("p", id, data);
        paths.push(file);
        await db.pglite.query(
          `INSERT INTO files(id,project_id,owner,path,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
       VALUES ($1,'p','skill:first',$2,$2,'text',$3,$4,$5,now(),now())`,
          [id, path, file, data.length, storage.computeHash(data)],
        );
      }
    } finally {
      await db.close();
    }
    const input = { home, deviceId: "device", release: "0.53.0", startedAt: 129, projects: [] };
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const app = createAppRecordsServices({
      home: staged,
      storageRoot,
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const browser = connection.sqlite.query("SELECT extension_id FROM extensions WHERE id='browser'").get();
      expect(browser).toEqual({ extension_id: owner.ownerId });
      const records = app.records.forOwner(owner);
      expect(await records.count({ kind: "skill" })).toBe(1);
      const item = await records.get("skill:first");
      expect(item?.value.files).toMatchObject({ "SKILL.md": { $asset: { byteLength: Buffer.byteLength(body) } } });
      const page = await readRecordSkillPage(
        {
          records,
          assets: app.records.forAssets(owner),
          isCurrent: async () => true,
          source: {
            ...owner,
            extensionInstanceId: "instance",
            installedExtensionId: "installed",
            installName: "skills",
            contributionId: "project-skills",
            kind: "skill",
            createdAt: "",
            updatedAt: "",
          },
        },
        { name: "deploy" },
      );
      expect(page.diagnostics).toEqual([]);
      expect(page.items[0]?.files.map((f) => f.content)).toEqual([body, "Details"]);
      expect(await readFile(paths[0]!, "utf8")).toBe(body);
    } finally {
      await app.records.close();
      connection.close();
    }
    await writeFile(paths[1]!, "Changed");
    await expect(stageSqliteRecords(input)).rejects.toThrow("integrity");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
