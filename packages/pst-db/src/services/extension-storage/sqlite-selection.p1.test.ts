import { expect, test } from "bun:test";
import { createSqliteDb } from "../../db/sqlite/open";
import { createDocumentStorageDBService } from "./document-storage";
import { populateExtensionStorageFixture } from "./extension-storage.fixture";

test.each([
  "stored",
  "derived",
  "legacy",
])("%s relationships never hydrate a collection for one numbered record or its parent", async (mode) => {
  const derive = mode === "derived" ? { kind: "expression" as const, expression: { variable: "value" } } : undefined;
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const sizes: number[] = [];
    const service = createDocumentStorageDBService(f.db, undefined, (event) => {
      if (event.phase === "records-queried") sizes.push(event.materialized ?? 0);
    });
    const records = service.open({ owner }).records;
    const core = service.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
    const items = Array.from({ length: 500 }, (_, i) => ({
      id: String(i),
      parent: i ? "0" : null,
      links: i === 499 ? ["0", "0"] : [],
    }));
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
        ...(mode === "legacy" ? { legacyRecordPrefix: "old/" } : {}),
        fields: {
          id: { path: ["id"], type: "string", derive },
          links: { path: ["links"], type: "array", derive },
          parent: { path: ["parent"], type: "string", derive },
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
    for (const op of ["contains", "containedBy"] as const) {
      const forward = op === "contains";
      const on = [{ sourceField: forward ? "links" : "id", relatedField: forward ? "id" : "links", op }];
      const linked = await records.query({ index: "tree", fields: ["id"], where: { exists: { index: "tree", on } } });
      expect(linked.records.map((row) => row.fields.id)).toEqual([forward ? "499" : "0"]);
      expect(sizes.pop()).toBeLessThanOrEqual(501);
    }
    expect((await records.aggregate({ index: "tree" })).count).toBe(500);
    expect((await records.aggregate({ index: "tree", groupBy: ["parent"] })).groups).toEqual([
      { value: ["0"], count: 499 },
      { value: [null], count: 1 },
    ]);
    await expect(records.aggregate({ index: "tree", groupBy: ["id"], groupLimit: 2 })).rejects.toThrow(
      "more than 2 groups",
    );
  } finally {
    await f.close();
  }
});

test("a lone surrogate cannot inherit the number assigned to a replacement character", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const service = createDocumentStorageDBService(f.db);
    const records = service.open({ owner }).records;
    const core = service.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
    const id = "ill\ufffd";
    await records.commit({
      operationId: "seed",
      edits: [
        { recordId: "invalid", replace: { id: "ill\ud800" } },
        { recordId: "valid", replace: { id } },
      ],
    });
    await core.commit({
      operationId: "number",
      edits: [
        {
          recordId: id,
          replace: { id, kind: "item", prefix: "X", value: 1, extensionId: owner.extensionId, aliases: [] },
        },
      ],
    });
    await records.defineIndexes([
      {
        name: "items",
        fields: { id: { path: ["id"], type: "string" }, label: { path: ["label"], type: "string" } },
        identity: { kind: "item", idField: "id", shorthandField: "label" },
      },
    ]);
    const page = await records.query({ index: "items" });
    expect(page.records.map((row) => row.recordId)).toEqual(["valid"]);
    const searched = await records.query({ index: "items", where: { field: "label", op: "eq", value: "X-1" } });
    expect(searched.records.map((row) => row.recordId)).toEqual(["valid"]);
  } finally {
    await f.close();
  }
});
