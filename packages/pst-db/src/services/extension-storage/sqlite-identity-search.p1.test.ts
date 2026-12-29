import { expect, test } from "bun:test";
import type { StoragePredicate } from "pst-sync-contracts";
import { createSqliteDb } from "../../db/sqlite/open";
import { createDocumentStorageDBService } from "./document-storage";
import { populateExtensionStorageFixture } from "./extension-storage.fixture";

test("searches on text or live resource numbers filter before hydrating the page", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const sizes: number[] = [];
    const service = createDocumentStorageDBService(f.db, undefined, (event) => {
      if (event.phase === "records-queried") sizes.push(event.materialized!);
    });
    const records = service.open({ owner }).records;
    const core = service.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
    const items = Array.from({ length: 40 }, (_, i) => ({
      id: String(i),
      position: i,
      title: i === 3 ? "See x-29" : "Text",
      code: "FORGED-1",
      body: "x".repeat(8192),
    }));
    await records.commit({
      operationId: "records",
      edits: items.map((item) => ({ recordId: `item/${item.id}`, replace: item })),
    });
    await core.commit({
      operationId: "numbers",
      edits: items.map(({ id }, i) => ({
        recordId: id,
        replace: {
          id,
          kind: "item",
          prefix: i === 19 ? "ΟΣ" : "X",
          value: i + 1,
          extensionId: owner.extensionId,
          aliases: i === 28 ? ["Z-2", "A-1"] : [],
        },
      })),
    });
    await records.defineIndexes([
      {
        name: "items",
        fields: {
          id: { type: "string", path: ["id"] },
          position: { type: "number", path: ["position"] },
          title: { type: "string", path: ["title"] },
          code: { type: "string", path: ["code"] },
          aliases: { type: "array", path: ["aliases"] },
        },
        identity: { kind: "item", idField: "id", shorthandField: "code", aliasesField: "aliases" },
        orderBy: [{ field: "position", direction: "asc" }],
      },
    ]);
    const search = (value: string): StoragePredicate => ({
      any: [
        { field: "title", op: "textContains", value },
        { field: "code", op: "textContains", value },
      ],
    });
    const base = { index: "items", fields: ["id", "code"], limit: 1 };
    const query = { ...base, where: search("x-29") };
    const first = await records.query(query);
    expect(first.records[0]?.fields).toEqual({ id: "3", code: "X-4" });
    const second = await records.query({ ...query, cursor: first.cursor! });
    expect(second.records[0]?.fields).toEqual({ id: "28", code: "X-29" });
    expect(second.cursor).toBeNull();
    expect(sizes).toEqual([2, 1]);
    for (const [where, id] of [
      [search("FORGED"), undefined],
      [{ field: "code", op: "in", value: ["X-29", "\0", "\ud800"] }, "28"],
      [{ field: "code", op: "equalsIgnoreCase", value: "ΟΣ-20".toLowerCase() }, "19"],
      [search("ΟΣ-20".toLowerCase()), "19"],
      [{ all: [search("x-29"), { not: { field: "code", op: "eq", value: "X-29" } }] }, "3"],
      [{ field: "aliases", op: "contains", value: "Z-2" }, "28"],
      [{ field: "aliases", op: "eq", value: ["A-1", "X-29", "Z-2"] }, "28"],
    ] satisfies [StoragePredicate, string | undefined][]) {
      const row = await records.query({ ...base, where });
      expect(row.records.map((record) => record.fields.id)).toEqual(id === undefined ? [] : [id]);
      expect(sizes.pop()).toBe(id === undefined ? 0 : 1);
      expect((await records.aggregate({ index: "items", where })).count).toBe(id === undefined ? 0 : 1);
    }
    await records.commit({
      operationId: "unregistered",
      edits: [{ recordId: "unregistered", replace: { id: "other", title: "X-29", position: -1 } }],
    });
    expect((await records.aggregate({ index: "items", where: search("x-29") })).count).toBe(2);
    await core.commit({
      operationId: "renumber",
      edits: [{ recordId: "28", set: { "/value": 99, "/aliases": ["X-29"] } }],
    });
    expect((await records.aggregate({ index: "items", where: search("x-29") })).count).toBe(1);
    expect((await records.query({ ...base, where: search("x-99") })).records[0]?.fields).toEqual({
      id: "28",
      code: "X-99",
    });
    expect(sizes.pop()).toBe(1);
  } finally {
    await f.close();
  }
});
