import { expect, test } from "bun:test";
import { attachDocumentFiles, documentFilesFor } from "./document-files";
import { createDocumentStorageDBService } from "./document-storage";
import { createExtensionStorageFixture } from "./extension-storage.fixture";
import { traceQueries } from "./sqlite-trace.fixture";

test("unchanged query declarations leave the stored catalog untouched", async () => {
  const f = await createExtensionStorageFixture();
  try {
    const catalog: string[] = [];
    const maintenance: string[] = [];
    const db = await traceQueries(f.db, (query) => {
      if (/^analyze/i.test(query)) maintenance.push(query);
      if (query.startsWith("update") && query.includes('"record_indexes"')) catalog.push(query);
    });
    attachDocumentFiles(db, documentFilesFor(f.db));
    const records = createDocumentStorageDBService(db).open({
      owner: { workbenchId: f.projectAId, extensionId: "ext.example" },
    }).records;
    const definition = {
      name: "items",
      prefix: "first/",
      fields: { title: { path: ["title"], type: "string" as const } },
    };
    await records.defineIndexes([definition]);
    expect(maintenance).toEqual([]);
    await records.commit({
      operationId: "seed",
      edits: ["first", "second"].map((name) => ({ recordId: `${name}/item`, replace: { title: name } })),
    });
    catalog.length = 0;
    await records.defineIndexes([definition]);
    expect(catalog).toHaveLength(0);
    expect((await records.query({ index: "items" })).records.map(({ recordId }) => recordId)).toEqual(["first/item"]);
    await records.defineIndexes([{ ...definition, prefix: "second/" }]);
    expect((await records.query({ index: "items" })).records.map(({ recordId }) => recordId)).toEqual(["second/item"]);
  } finally {
    await f.close();
  }
});
