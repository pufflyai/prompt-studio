import { expect, test } from "bun:test";
import { createSqliteDb } from "../../db/sqlite/open";
import { createDocumentStorageDBService } from "./document-storage";
import { populateExtensionStorageFixture } from "./extension-storage.fixture";

test("declared relationships never hydrate a collection for one numbered record or its parent", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const sizes: number[] = [];
    const service = createDocumentStorageDBService(f.db, undefined, (event) => {
      if (event.phase === "records-queried") sizes.push(event.materialized ?? 0);
    });
    const records = service.open({ owner }).records;
    const core = service.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
    const items = Array.from({ length: 500 }, (_, i) => ({ id: String(i), parent: i ? "0" : null }));
    await records.commit({
      operationId: "seed",
      edits: items.map((item) => ({ recordId: `item/${item.id}`, replace: item })),
    });
    await core.commit({
      operationId: "numbers",
      edits: items.map(({ id }, i) => ({
        recordId: id,
        replace: { id, kind: "item", prefix: "X", value: i + 1, extensionId: owner.extensionId, aliases: [] },
      })),
    });
    await records.defineIndexes([
      {
        name: "tree",
        prefix: "item/",
        fields: {
          id: { path: ["id"], type: "string" },
          parent: { path: ["parent"], type: "string" },
          label: { path: ["label"], type: "string" },
          path: { path: ["path"], type: "string" },
          parentLabel: {
            type: "string",
            lookup: { index: "tree", on: [{ sourceField: "parent", relatedField: "id" }], field: "label" },
          },
        },
        identity: { kind: "item", idField: "id", shorthandField: "label" },
        hierarchy: {
          idField: "id",
          parentField: "parent",
          labelField: "label",
          breadcrumbField: "path",
          separator: " / ",
        },
        equality: ["id"],
        orderBy: [{ field: "id", direction: "desc" }],
      },
    ]);
    const query = { index: "tree", where: { field: "id", op: "eq" as const, value: "499" }, limit: 1 };
    const row = await records.query({ ...query, fields: ["id", "label"] });
    expect(row.records[0]?.fields).toEqual({ id: "499", label: "X-500" });
    expect(sizes.pop()).toBe(1);
    const related = await records.query({ ...query, fields: ["parentLabel", "path"] });
    expect(related.records[0]?.fields).toEqual({ parentLabel: "X-1", path: "X-1 / X-500" });
    expect(sizes.pop()).toBeLessThanOrEqual(3);
    expect((await records.aggregate({ index: "tree" })).count).toBe(500);
  } finally {
    await f.close();
  }
});
