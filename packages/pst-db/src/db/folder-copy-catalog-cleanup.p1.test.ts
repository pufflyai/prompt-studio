import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { createStorageCleanup } from "../legacy/db/retired-storage-cleanup";
import { createDocumentStorageDBService } from "../legacy/services/extension-storage/document-storage";
import { createExtensionStorageFixture } from "../legacy/services/extension-storage/extension-storage.fixture";
import { createDb } from "./connection.pglite";
import { documents, owners } from "./schemas.pg";

for (const mode of ["startup", "deferred"] as const)
  test(`${mode} cleanup removes old Cloud folder copy catalogs and keeps other storage`, async () => {
    const root = await mkdtemp(join(tmpdir(), "pstdio-folder-copy-catalogs-"));
    const path = join(root, "database");
    const f = await createExtensionStorageFixture(path);
    let close = f.close;
    let db = f.db;
    try {
      const catalog = {
        workbenchId: f.projectAId,
        extensionId: JSON.stringify(["pstdio.folder-recovery.catalog-v1", "https://manager.example", "alice"]),
      };
      const current = { workbenchId: f.projectAId, extensionId: "example.current" };
      const service = createDocumentStorageDBService(db);
      // Folder copies kept their source roots in the owner's shared "records" document.
      await service.documents.open("records").transaction(catalog, async ({ document }) => {
        document.getMap("sources").set('["laptop","source"]', { deviceId: "laptop" });
      });
      await service.open({ owner: current }).records.commit({
        operationId: "save",
        edits: [{ recordId: "one", replace: { title: "Keep" } }],
      });
      const [before] = await db.select().from(owners).where(eq(owners.extension_id, catalog.extensionId));
      expect(await db.select().from(documents).where(eq(documents.owner_id, before!.id))).not.toEqual([]);

      if (mode === "startup") {
        await close();
        const reopened = await createDb({ path });
        db = reopened.db;
        close = reopened.close;
      } else await createStorageCleanup(db, path, [], true, async () => {}).run(() => false);

      expect(await db.select().from(owners).where(eq(owners.extension_id, catalog.extensionId))).toEqual([]);
      expect(await db.select().from(documents).where(eq(documents.owner_id, before!.id))).toEqual([]);
      expect(await createDocumentStorageDBService(db).open({ owner: current }).records.list()).toHaveLength(1);
    } finally {
      await close();
      await rm(root, { recursive: true, force: true });
    }
  });
