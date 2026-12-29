import { expect, test } from "bun:test";
import type { StorageRecordIndex } from "pst-sync-contracts";
import { createDocumentStorageDBService } from "./document-storage";
import { createExtensionStorageFixture } from "./extension-storage.fixture";

test("grouped counts and numeric totals agree on the same records", async () => {
  const f = await createExtensionStorageFixture();
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "grouped" };
    const records = createDocumentStorageDBService(f.db).open({ owner }).records;
    const index: StorageRecordIndex = {
      name: "items",
      fields: { group: { path: ["group"], type: "string" }, amount: { path: ["amount"], type: "number" } },
    };
    await records.commit({
      operationId: "seed",
      edits: [
        { recordId: "a", replace: { group: "x", amount: 2 } },
        { recordId: "b", replace: { group: "x", amount: 3 } },
        { recordId: "c", replace: { group: "y", amount: null } },
        { recordId: "d", replace: { group: "z", amount: -7 } },
        { recordId: "e", replace: { group: "e", amount: 0.1 } },
        { recordId: "f", replace: { group: "f", amount: 0.2 } },
      ],
    });
    await records.defineIndexes([index]);
    const result = await records.aggregate({
      index: "items",
      groupBy: "group",
      metrics: {
        sum: { operation: "sum", field: "amount" },
        min: { operation: "min", field: "amount" },
        max: { operation: "max", field: "amount" },
      },
    });
    expect(result.count).toBe(6);
    expect(result.metrics).toEqual({ sum: -1.7, min: -7, max: 3 });
    expect(result.groups).toContainEqual({ value: "y", count: 1, metrics: { sum: 0, min: null, max: null } });
  } finally {
    await f.close();
  }
});
