import { expect, test } from "bun:test";
import { link, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "../../db/connection.pglite";
import { createDocumentFiles } from "../../services/extension-storage/document-files";
import { inventoryHome } from "./inventory";

test("the rollback inventory verifies the complete saved document and file copies, without following a saved path", async () => {
  const source = await createDb({ path: ":memory:" });
  const home = await mkdtemp(join(tmpdir(), "rollback-document-"));
  const root = join(home, "pstdio.db-documents");
  const pg = source.pglite;
  const check = () => inventoryHome(pg, async () => {}, { original: join(home, "unused"), restored: home });
  try {
    const files = createDocumentFiles(root);
    const put = (kind: "state" | "update" | "copy" | "operations", value: string) =>
      files.put("p", 1, kind, Buffer.from(value));
    const snapshot = await put("state", "old"),
      update = await put("update", "tail"),
      operations = await put("operations", "{}");
    const baseline = await put("copy", "first"),
      pending = await put("copy", "next");
    const head = await files.writeHead("p", 1, {
      format: 1,
      foldedRevision: 0,
      revision: 1,
      snapshot,
      updates: [{ ...update, revision: 1 }],
      operations,
    });
    await pg.exec(`
   INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Before','P',now(),now());
   INSERT INTO owners(project_id,extension_id) VALUES('p','example.records');
   INSERT INTO documents(id,owner_id,key,kind,revision,state_sha256,state_bytes)
   SELECT 1,id,'records','local',1,'${head.sha256}',${head.bytes} FROM owners WHERE project_id='p';
   INSERT INTO file_projections(owner_id,root,path,document_id,baseline_sha256,baseline_bytes,pending_sha256,pending_bytes)
   SELECT id,'example','/ignored',1,'${baseline.sha256}',${baseline.bytes},'${pending.sha256}',${pending.bytes} FROM owners WHERE project_id='p';`);
    await expect(inventoryHome(pg, async () => {})).rejects.toThrow("document root");
    await check();
    const folder = join(root, "p-70", "1");
    for (const [kind, reference] of [
      ["head", head],
      ["state", snapshot],
      ["update", update],
      ["operations", operations],
      ["copy", baseline],
      ["copy", pending],
    ] as const) {
      const path = join(folder, files.name(kind, reference));
      const original = await readFile(path);
      await writeFile(path, Buffer.alloc(original.length));
      await expect(check()).rejects.toThrow();
      await writeFile(path, original);
    }
    const file = join(folder, files.name("state", snapshot));
    await rename(file, join(home, "outside"));
    await link(join(home, "outside"), file);
    await expect(check()).rejects.toThrow("document file");
    await rm(file);
    await rename(join(home, "outside"), file);
    await check();
    await pg.exec("UPDATE documents SET revision=2");
    await expect(check()).rejects.toThrow("revision");
    await pg.exec("UPDATE documents SET revision=1; UPDATE file_projections SET pending_bytes=NULL");
    await expect(check()).rejects.toThrow("copy");
  } finally {
    await source.close();
    await rm(home, { recursive: true, force: true });
  }
}, 30000);
