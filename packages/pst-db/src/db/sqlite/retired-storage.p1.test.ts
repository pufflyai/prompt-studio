import { expect, spyOn, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createDocumentStorageDBService as createLegacyStorage } from "../../legacy/services/extension-storage/document-storage";
import { createExtensionStorageFixture } from "../../legacy/services/extension-storage/extension-storage.fixture";
import { withOrderedOwner } from "../../legacy/services/extension-storage/ordered-journal";
import { saveOrderedMarker } from "../../legacy/services/extension-storage/ordered-native-metadata";
import { createDocumentStorageDBService } from "../../services/extension-storage/document-storage";
import { createDb } from "./remote";

test("the first quiet SQLite pass retires legacy private history, catalogs and dependency markers", async () => {
  const root = await mkdtemp(join(tmpdir(), "sqlite-retirement-"));
  const path = join(root, "pstdio.db");
  const f = await createExtensionStorageFixture(path);
  const current = { workbenchId: f.projectAId, extensionId: "example.records" };
  const account = (name: string) => ({
    ...current,
    extensionId: JSON.stringify([name, "https://manager.example", "alice"]),
  });
  const retired = account("pstdio.personal-history");
  const catalog = account("pstdio.folder-recovery.catalog-v1");
  const marker = JSON.stringify(["ordered-dependency", "orphan"]);
  let close = f.close;
  try {
    const service = createLegacyStorage(f.db);
    for (const owner of [retired, current, catalog])
      await service
        .open({ owner })
        .records.commit({ operationId: "save", edits: [{ recordId: "one", replace: { title: "Example" } }] });
    await withOrderedOwner(f.db, current, async (_, tx) => {
      await saveOrderedMarker(tx, current, marker, { epoch: "aaa" });
    });
    await close();
    const next = await createDb({ path });
    close = next.close;
    const counts = async () =>
      next.db.get<{ catalogs: number; markers: number; history: number }>(sql`SELECT
    (SELECT count(*) FROM owners WHERE extension_id=${catalog.extensionId}) AS catalogs,
    (SELECT count(*) FROM documents WHERE key=${marker}) AS markers,
    (SELECT count(*) FROM records JOIN owners ON owners.id=records.owner_id WHERE extension_id=${retired.extensionId}) AS history`);
    expect(await counts()).toEqual({ catalogs: 1, markers: 1, history: 1 });
    const errors: unknown[] = [];
    const timer = spyOn(globalThis, "setTimeout");
    const stop = next.startCleanup(
      () => true,
      (e) => errors.push(e),
    );
    try {
      const firstPass = timer.mock.calls.find(([, delay]) => delay === 60000)?.[0];
      timer.mockRestore();
      if (typeof firstPass !== "function") throw Error("Missing first maintenance pass");
      firstPass();
      for (let i = 0; i < 100 && !errors.length && (await counts())?.catalogs; i++) await Bun.sleep(10);
    } finally {
      timer.mockRestore();
      await stop();
    }
    expect(errors).toEqual([]);
    expect(await counts()).toEqual({ catalogs: 0, markers: 0, history: 0 });
    await close();
    const opened = await createDb({ path });
    close = opened.close;
    expect(await createDocumentStorageDBService(opened.db).open({ owner: current }).records.list()).toHaveLength(1);
  } finally {
    await close();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);
