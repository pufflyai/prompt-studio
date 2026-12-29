import { afterAll, beforeAll, expect, test } from "bun:test";
import type { RecordEdit, StorageRecordIndex } from "pst-sync-contracts";
import { createDocumentStorageDBService } from "./document-storage";
import { createExtensionStorageFixture } from "./extension-storage.fixture";
import { defineRecordIndexes } from "./record-index-definition";
import { createRecordQueries } from "./record-queries";

let f: Awaited<ReturnType<typeof createExtensionStorageFixture>>;
let owner: { workbenchId: string; extensionId: string };
let records: ReturnType<ReturnType<typeof createDocumentStorageDBService>["open"]>["records"];
const indexes: StorageRecordIndex[] = [
  {
    name: "resources",
    prefix: "resource/",
    fields: {
      id: { path: ["id"], type: "string" },
      parent: { path: ["parent"], type: "string" },
      title: { path: ["title"], type: "string" },
      dependencies: { path: ["dependencies"], type: "array" },
      breadcrumb: { path: ["breadcrumb"], type: "string" },
      group: {
        type: "string",
        lookup: { index: "placements", on: [{ sourceField: "id", relatedField: "resourceId" }], field: "group" },
      },
      dependencyTitle: {
        type: "string",
        lookup: {
          index: "resources",
          on: [{ sourceField: "dependencies", relatedField: "id", op: "contains" }],
          field: "title",
        },
      },
    },
    equality: ["id"],
    hierarchy: {
      idField: "id",
      parentField: "parent",
      labelField: "title",
      breadcrumbField: "breadcrumb",
      separator: " / ",
    },
  },
  {
    name: "placements",
    prefix: "placement/",
    fields: { resourceId: { path: ["resourceId"], type: "string" }, group: { path: ["group"], type: "string" } },
    equality: ["resourceId"],
  },
];
beforeAll(async () => {
  f = await createExtensionStorageFixture();
  owner = { workbenchId: f.projectAId, extensionId: "related-scale" };
  records = createDocumentStorageDBService(f.db).open({ owner }).records;
  for (let offset = 0; offset < 300; offset += 100)
    await records.commit({
      operationId: String(offset),
      edits: Array.from({ length: 100 }, (_, i): RecordEdit[] => {
        const id = String(offset + i);
        return [
          {
            recordId: `resource/${id}`,
            replace: {
              id,
              title: `Resource ${id}`,
              expectedGroup: "release",
              parent: id === "299" ? "0" : null,
              dependencies: id === "299" ? ["0"] : [],
            },
          },
          { recordId: `placement/${id}`, replace: { resourceId: id, group: id === "299" ? "release" : "draft" } },
        ];
      }).flat(),
    });
  await records.defineIndexes(indexes);
}, 30000);
afterAll(async () => {
  await f?.close();
});

test("a projected conditional reads its related field only for rows that need it", async () => {
  const index: StorageRecordIndex = {
    ...indexes[0],
    fields: {
      ...indexes[0].fields,
      relatedGroup: {
        type: "string",
        lookup: {
          index: "placements",
          on: [
            { sourceField: "id", relatedField: "resourceId" },
            { sourceField: "expectedGroup", relatedField: "group" },
          ],
          field: "group",
        },
      },
      expectedGroup: { type: "string", path: ["expectedGroup"] },
    },
  };
  await records.defineIndexes([...indexes, { ...index, name: "conditional" }]);
  const { records: rows } = await records.query({
    index: "conditional",
    fields: ["displayGroup"],
    limit: 300,
    computed: {
      displayGroup: {
        type: "string",
        expression: {
          op: "if",
          args: [
            { op: "eq", args: [{ field: "id" }, { literal: "299" }] },
            { field: "relatedGroup" },
            { literal: "Skipped" },
          ],
        },
      },
    },
  });
  expect(rows.filter((row) => row.fields.displayGroup === "Skipped")).toHaveLength(299);
  expect(rows.find((row) => row.recordId === "resource/299")?.fields.displayGroup).toBe("release");
});

test("grouped counts resolve related keys across the collection", async () => {
  expect((await records.aggregate({ index: "resources", groupBy: "group", groupLimit: 10 })).groups).toContainEqual({
    value: "release",
    count: 1,
  });
});

test("large relationship keys preserve duplicate ordering", async () => {
  const other = createDocumentStorageDBService(f.db).open({ owner: { ...owner, extensionId: "large-keys" } }).records;
  await other.defineIndexes(indexes);
  const key = (n: number) => "x".repeat(32768) + n;
  for (let offset = 0; offset < 260; offset += 32) {
    const edits = Array.from({ length: Math.min(32, 260 - offset) }, (_, i) => ({
      recordId: `placement/${offset + i + 1}`,
      replace: { resourceId: key(offset + i + 1), group: `large/${offset + i + 1}` },
    }));
    await other.commit({ operationId: `target-${offset}`, edits });
  }
  await other.commit({
    operationId: "duplicate",
    edits: [{ recordId: "placement/000-first", replace: { resourceId: key(1), group: "large/000-first" } }],
  });
  await other.commit({
    operationId: "sources",
    edits: Array.from({ length: 40 }, (_, i) => ({
      recordId: `resource/${String(i).padStart(3, "0")}`,
      replace: { id: key(i + 1) },
    })),
  });
  const page = await other.query({ index: "resources", fields: ["group"], limit: 40 });
  expect(page.records.map((row) => row.fields.group)).toEqual(
    Array.from({ length: 40 }, (_, i) => (i === 0 ? "large/000-first" : `large/${i + 1}`)),
  );
});

test("dependency membership ignores empty source arrays", async () => {
  expect(
    (
      await records.query({
        index: "resources",
        where: {
          exists: { index: "resources", on: [{ sourceField: "dependencies", relatedField: "id", op: "contains" }] },
        },
        fields: ["id"],
      })
    ).records.map((record) => record.fields.id),
  ).toEqual(["299"]);
});

test("breadcrumbs resolve the parent key for the one child", async () => {
  expect(
    (
      await records.query({
        index: "resources",
        where: { field: "id", op: "eq", value: "299" },
        fields: ["breadcrumb"],
      })
    ).records[0].fields.breadcrumb,
  ).toBe("Resource 0 / Resource 299");
});

test("breadcrumb search matches a complete lineage", async () => {
  const where = { field: "breadcrumb", op: "textContains", value: "resource 0 / resource 299" } as const;
  expect(
    (await records.query({ index: "resources", where, fields: ["id"] })).records.map((row) => row.fields.id),
  ).toEqual(["299"]);
});

test("forward array lookups return the referenced resource", async () => {
  expect(
    (
      await records.query({
        index: "resources",
        where: { field: "id", op: "eq", value: "299" },
        fields: ["dependencyTitle"],
      })
    ).records[0].fields.dependencyTitle,
  ).toBe("Resource 0");
});

test("serial queries return consistent results inside an outer records transaction", async () => {
  const { queryIn } = createRecordQueries(f.db, owner);
  await f.db.transaction(async (tx) => {
    for (let i = 0; i < 4; i++) {
      const page = await queryIn(tx, { index: "resources", fields: ["group"], limit: 1 });
      expect(page.records[0].fields.group).toBe("draft");
    }
  });
});

test("ordered core identity lookups resolve the matching shorthand", async () => {
  const core = createDocumentStorageDBService(f.db).open({ owner: { ...owner, extensionId: "pstdio" } }).records;
  for (let offset = 0; offset < 300; offset += 100)
    await core.commit({
      operationId: `identities-${offset}`,
      edits: Array.from({ length: 100 }, (_, i) => {
        const id = String(offset + i);
        return {
          recordId: id,
          replace: {
            id,
            kind: "thing",
            prefix: "X",
            value: offset + i + 1,
            extensionId: owner.extensionId,
            aliases: [],
          },
        };
      }),
    });
  const identified: StorageRecordIndex = {
    ...indexes[0],
    identity: { kind: "thing", idField: "id", shorthandField: "shorthand" },
    fields: { ...indexes[0].fields, shorthand: { path: ["unused"], type: "string" } },
  };
  await records.defineIndexes([...indexes, { ...identified, name: "identified" }]);
  const ordered: StorageRecordIndex = {
    ...identified,
    name: "identified-ordered",
    orderBy: [{ field: "title", direction: "asc" }],
  };
  await records.defineIndexes([...indexes, ordered]);
  const selected = await records.query({ index: ordered.name, fields: ["shorthand"], limit: 1 });
  expect(selected.records.map((row) => row.fields.shorthand)).toEqual(["X-1"]);
});

test("a selective lookup returns the matching field inside an outer transaction", async () => {
  await defineRecordIndexes(f.db, owner, indexes);
  const { queryIn } = createRecordQueries(f.db, owner);
  try {
    await f.db.transaction(async (tx) => {
      const result = await queryIn(tx, {
        index: "resources",
        fields: ["group"],
        where: { field: "id", op: "eq", value: "299" },
        limit: 1,
      });
      expect(result.records.map((r) => r.fields.group)).toEqual(["release"]);
    });
  } finally {
    await records.defineIndexes(indexes);
  }
});
