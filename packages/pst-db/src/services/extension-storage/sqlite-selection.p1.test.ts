import { expect, test } from "bun:test";
import type { StoragePredicate } from "pst-sync-contracts";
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
    const parent: StoragePredicate = {
      exists: {
        index: "tree",
        on: [{ sourceField: "id", relatedField: "parent" }],
        where: { field: "id", op: "ne", value: "0" },
      },
    };
    const checks: [StoragePredicate, string[]][] = [
      [parent, ["0"]],
      [{ all: [parent, { field: "id", op: "eq", value: "0" }] }, ["0"]],
      [{ all: [parent, query.where] }, []],
      [
        {
          exists: {
            index: "tree",
            on: [{ sourceField: "id", relatedField: "parent" }],
            where: { field: "label", op: "eq", value: "X-500" },
          },
        },
        ["0"],
      ],
    ];
    const loaded: number[] = [];
    for (const [where, ids] of checks) {
      const page = await records.query({ index: "tree", fields: ["id"], limit: 1, where });
      expect(page.records.map((row) => row.fields.id)).toEqual(ids);
      expect((await records.aggregate({ index: "tree", where })).count).toBe(ids.length);
      loaded.push(sizes.pop()!);
    }
    for (const op of ["contains", "containedBy"] as const) {
      const forward = op === "contains";
      const on = [{ sourceField: forward ? "links" : "id", relatedField: forward ? "id" : "links", op }];
      const linked = await records.query({ index: "tree", fields: ["id"], where: { exists: { index: "tree", on } } });
      expect(linked.records.map((row) => row.fields.id)).toEqual([forward ? "499" : "0"]);
      loaded.push(sizes.pop()!);
    }
    expect(loaded).toEqual([1, 1, 0, 1, 1, 1]);
    const leaves = {
      index: "tree",
      fields: ["id"],
      limit: 2,
      where: { not: parent },
      orderBy: [{ field: "id", direction: "asc" as const }],
    };
    const first = await records.query(leaves);
    const second = await records.query({ ...leaves, cursor: first.cursor! });
    expect([...first.records, ...second.records].map((row) => row.fields.id)).toEqual(["1", "10", "100", "101"]);
    expect(sizes.splice(-2)).toEqual([3, 3]);
    const unsupported: StoragePredicate = {
      exists: {
        index: "tree",
        on: [{ sourceField: "id", relatedField: "parent" }],
        where: { test: { literal: true } },
      },
    };
    const fallback = await records.query({ ...query, fields: ["id"], where: { all: [unsupported, query.where] } });
    expect(fallback.records).toEqual([]);
    expect(sizes.pop()).toBe(1);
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

test("projected predicates select ordered pages and groups without hydrating unrelated record bodies", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const sizes: number[] = [];
    const storage = createDocumentStorageDBService(f.db, undefined, (event) => {
      if (event.phase === "records-queried") sizes.push(event.materialized!);
    });
    const records = storage.open({ owner: { workbenchId: f.projectAId, extensionId: "example.catalog" } }).records;
    await records.defineIndexes([
      {
        name: "items",
        fields: {
          id: { type: "string", path: ["id"] },
          rank: { type: "number", path: ["rank"] },
          label: { type: "string", path: ["label"] },
          tags: { type: "array", path: ["tags"] },
          flags: { type: "object", path: ["flags"] },
        },
        orderBy: [
          { field: "rank", direction: "desc" },
          { field: "id", direction: "asc" },
        ],
      },
    ]);
    await records.commit({
      operationId: "seed",
      edits: Array.from({ length: 500 }, (_, i) => {
        const id = String(i).padStart(3, "0");
        return {
          recordId: id,
          replace: {
            id,
            rank: Math.floor(i / 2),
            label: `É😀${id}`,
            tags: [id],
            flags: { [id]: null },
            body: "x".repeat(256),
          },
        };
      }),
    });
    const base = { index: "items", fields: ["id", "rank"], limit: 100 };
    const range = { field: "id", op: "gt" as const, value: "490" };
    const criteria: StoragePredicate[] = [
      range,
      { field: "id", op: "contains", value: "490" },
      { field: "label", op: "textContains", value: "é😀490" },
      { field: "flags", op: "hasKey", value: "490" },
      { field: "tags", op: "contains", value: "490" },
    ];
    for (const where of criteria) {
      const result = await records.query({ ...base, where });
      expect(result.records.length).toBe(where === range ? 9 : 1);
      expect((await records.aggregate({ index: "items", where })).count).toBe(result.records.length);
    }
    expect(sizes).toEqual([9, 1, 1, 1, 1]);
    const query = {
      ...base,
      where: { all: [range, { not: { field: "id", op: "contains" as const, value: "498" } }] },
      limit: 3,
    };
    const first = await records.query(query);
    const second = await records.query({ ...query, cursor: first.cursor! });
    expect(first.records.map((r) => r.fields.id)).toEqual(["499", "496", "497"]);
    expect(second.records.map((r) => r.fields.id)).toEqual(["494", "495", "492"]);
    expect(sizes.slice(-2)).toEqual([4, 4]);
    const grouped = await records.aggregate({ index: "items", where: query.where, groupBy: "rank" });
    expect(grouped.count).toBe(8);
    expect(grouped.groups.map((g) => g.count)).toEqual([1, 2, 2, 2, 1]);
    const locale = await records.query({ ...base, where: range, textOrder: { field: "id", locale: "en" }, limit: 3 });
    expect(locale.records.map((r) => r.fields.id)).toEqual(["498", "499", "496"]);
    expect(sizes.pop()).toBe(9);
    const stats = await records.aggregate({
      index: "items",
      where: query.where,
      metrics: { total: { operation: "sum", field: "rank" } },
      statistics: { ranks: { type: "unique", field: "rank" } },
      fingerprint: ["id", "rank"],
    });
    expect(stats.metrics?.total).toBe(1976);
    expect(stats.statistics?.ranks).toEqual({ type: "unique", count: 5 });
    expect(stats.fingerprint).toBeTruthy();
  } finally {
    await f.close();
  }
});

test("projected matches preserve Unicode, typed nulls, invalid values and negation", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const records = createDocumentStorageDBService(f.db).open({ owner }).records;
    await records.defineIndexes([
      {
        name: "mixed",
        fields: {
          title: { type: "string", path: ["title"] },
          tags: { type: "array", path: ["tags"] },
          flags: { type: "object", path: ["flags"] },
          rank: { type: "number", path: ["rank"] },
        },
      },
    ]);
    await records.commit({
      operationId: "seed",
      edits: [
        {
          recordId: "a",
          replace: { title: "ÉİẞΣ😀\u0000", rank: 1e-8, tags: ["a", "é"], flags: { "é.😀": false, null: null } },
        },
        { recordId: "b", replace: { title: "AZ", rank: 10, tags: ["a", 3], flags: ["é.😀"] } },
        { recordId: "c", replace: { title: null, rank: null, tags: [], flags: {} } },
        { recordId: "d", replace: { title: false, rank: "11", flags: "😀" } },
        { recordId: "e", replace: { title: "", flags: null, tags: null } },
        { recordId: "f", replace: {} },
      ],
    });
    const cases: [StoragePredicate, string][] = [
      [{ field: "title", op: "contains", value: "\ude00\u0000" }, "a"],
      [{ field: "title", op: "equalsIgnoreCase", value: "éi\u0307ßς😀\u0000" }, "a"],
      [{ field: "title", op: "textContains", value: "" }, "abe"],
      [{ field: "title", op: "equalsIgnoreCase", value: "" }, "e"],
      [{ field: "title", op: "exists" }, "abce"],
      [{ field: "title", op: "missing" }, "df"],
      [{ field: "tags", op: "contains", value: "a" }, "a"],
      [{ field: "tags", op: "containsAll", value: [] }, "ac"],
      [{ field: "tags", op: "overlaps", value: ["é"] }, "a"],
      [{ field: "flags", op: "hasKey", value: "é.😀" }, "a"],
      [{ field: "flags", op: "hasKey", value: "0" }, ""],
      [{ field: "flags", op: "hasKey", value: null }, "a"],
      [{ field: "flags", op: "missing" }, "bdf"],
      [{ field: "flags", op: "exists" }, "ace"],
      [{ field: "flags", op: "eq", value: null }, "bdef"],
      [{ field: "tags", op: "eq", value: ["a", "é"] }, "a"],
      [{ field: "tags", op: "missing" }, "bdf"],
      [{ field: "tags", op: "eq", value: null }, "bdef"],
      [{ field: "rank", op: "gt", value: 0 }, "ab"],
      [{ field: "rank", op: "textContains", value: "1e-8" }, "a"],
      [{ not: { field: "rank", op: "gte", value: 10 } }, "acdef"],
      [{ not: { field: "rank", op: "lte", value: null } }, "abcdef"],
      [{ not: { field: "title", op: "contains", value: "z" } }, "acdef"],
    ];
    for (const where of [
      { field: "title", op: "contains" as const, value: 10 },
      { field: "title", op: "contains" as const, value: null },
      { field: "rank", op: "lt" as const, value: "11" },
    ]) {
      await expect(records.query({ index: "mixed", where })).rejects.toThrow("Query value must be");
      await expect(records.aggregate({ index: "mixed", where })).rejects.toThrow("Query value must be");
    }
    for (const [where, ids] of cases) {
      const page = await records.query({ index: "mixed", fields: ["title"], where });
      expect(page.records.map((row) => row.recordId).join("")).toBe(ids);
      expect((await records.aggregate({ index: "mixed", where })).count).toBe(ids.length);
    }
  } finally {
    await f.close();
  }
});

test("installing a derived index preserves null fields and nested keys just like a later write", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const records = createDocumentStorageDBService(f.db).open({ owner }).records;
    const derive = { kind: "expression" as const, expression: { variable: "value" } };
    const write = (recordId: string) =>
      records.commit({
        operationId: recordId,
        edits: [{ recordId, replace: { label: null, metadata: { tag: null } } }],
      });
    await write("before");
    await records.defineIndexes([
      {
        name: "items",
        fields: {
          label: { path: ["label"], type: "string", derive },
          metadata: { path: ["metadata"], type: "object", derive },
        },
      },
    ]);
    await write("after");
    const matching = async (where: StoragePredicate) =>
      (await records.query({ index: "items", where })).records.map((row) => row.recordId).sort();
    expect(await matching({ field: "metadata", op: "hasKey", value: "tag" })).toEqual(["after", "before"]);
    expect(await matching({ field: "label", op: "exists" })).toEqual(["after", "before"]);
  } finally {
    await f.close();
  }
});

test("relationship tuples preserve scope, missing keys and exact string membership", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const owner = { workbenchId: f.projectAId, extensionId: "example.catalog" };
    const records = createDocumentStorageDBService(f.db).open({ owner }).records;
    const fields = {
      group: { type: "number" as const, path: ["group"] },
      id: { type: "string" as const, path: ["id"] },
      links: { type: "array" as const, path: ["links"] },
    };
    await records.defineIndexes([
      { name: "a", prefix: "a/", fields },
      { name: "b", prefix: "b/", fields },
    ]);
    const id = "a\u0000😀\ud800";
    await records.commit({
      operationId: "cross",
      edits: [
        { recordId: "a/0", replace: { id, group: 1 } },
        { recordId: "a/1", replace: { id, group: 2, links: [id] } },
        { recordId: "a/2", replace: { id, group: null } },
        { recordId: "b/0", replace: { links: [id, id], group: 1 } },
        { recordId: "b/1", replace: { links: [id, 3], group: 2 } },
        { recordId: "b/2", replace: { links: [id], group: null } },
      ],
    });
    const where: StoragePredicate = {
      exists: {
        index: "b",
        on: [
          { sourceField: "group", relatedField: "group" },
          { sourceField: "id", relatedField: "links", op: "containedBy" },
        ],
      },
    };
    const select = async (where: StoragePredicate) =>
      (await records.query({ index: "a", where, fields: [] })).records.map((row) => row.recordId);
    expect(await select(where)).toEqual(["a/0"]);
    expect(await select({ not: where })).toEqual(["a/1", "a/2"]);
    const nested: StoragePredicate = {
      exists: { index: "a", on: [{ sourceField: "group", relatedField: "group" }], where },
    };
    expect(await select(nested)).toEqual(["a/0"]);
  } finally {
    await f.close();
  }
});

test("the root exists even for a null record, while an absent property stays missing", async () => {
  const f = await populateExtensionStorageFixture(createSqliteDb({ path: ":memory:" }));
  try {
    const records = createDocumentStorageDBService(f.db).open({
      owner: { workbenchId: f.projectAId, extensionId: "example.catalog" },
    }).records;
    await records.commit({
      operationId: "roots",
      edits: [
        { recordId: "a", replace: null },
        { recordId: "b", replace: "String" },
      ],
    });
    await records.defineIndexes([
      { name: "roots", fields: { root: { type: "string", path: [] }, child: { type: "string", path: ["child"] } } },
    ]);
    for (const field of ["root", "child"])
      for (const op of ["exists", "missing"] as const) {
        const where = { field, op };
        const expected = (field === "root") === (op === "exists") ? ["a", "b"] : [];
        expect((await records.query({ index: "roots", where })).records.map((row) => row.recordId)).toEqual(expected);
        expect((await records.aggregate({ index: "roots", where })).count).toBe(expected.length);
      }
  } finally {
    await f.close();
  }
});
