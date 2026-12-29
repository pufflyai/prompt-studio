import { expect, test } from "bun:test";
import type { StorageRecordIndex } from "pst-sync-contracts";
import { createDocumentStorageDBService } from "./document-storage";
import { createExtensionStorageFixture } from "./extension-storage.fixture";
import { defineRecordIndexes } from "./record-index-definition";

test("a nonleading equality predicate excludes every ordered resource", async () => {
  const f = await createExtensionStorageFixture();
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "ext.example" };
    const records = createDocumentStorageDBService(f.db).open({ owner }).records;
    const index: StorageRecordIndex = {
      name: "work-items",
      fields: {
        id: { path: ["id"], type: "string" },
        status: { path: ["status"], type: "string" },
        rank: { path: ["rank"], type: "number" },
      },
      equality: ["id", "status"],
      orderBy: [{ field: "rank", direction: "asc" }],
    };
    await defineRecordIndexes(f.db, owner, [index]);
    await records.commit({
      operationId: "seed",
      edits: Array.from({ length: 5000 }, (_, rank) => ({
        recordId: `item-${rank}`,
        replace: { id: `item-${rank}`, status: "ready", rank },
      })),
    });
    const where = { field: "status", op: "eq" as const, value: "done" };
    expect((await records.query({ index: index.name, where, fields: ["id"], limit: 100 })).records).toEqual([]);
    await records.defineIndexes([]);
  } finally {
    await f.close();
  }
});
