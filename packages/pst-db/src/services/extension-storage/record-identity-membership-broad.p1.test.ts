import { expect, test } from "bun:test";
import type { RecordEdit, StoragePredicate, StorageRecordIndex } from "pst-sync-contracts";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import * as schema from "../../db/sqlite/tables";
import { createDocumentStorageDBService } from "./document-storage";

test("broad filtered counts include each matching identity once", async () => {
  const connection = createDb({ path: ":memory:" });
  const db = connection.db;
  const owner = { workbenchId: crypto.randomUUID(), extensionId: "search.example" };
  const store = createDocumentStorageDBService(db);
  const rows = store.open({ owner }).records;
  const core = store.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
  const projected = (path: string, type: "string" | "boolean" | "number") => ({
    path: [path],
    type,
    derive: { kind: "expression" as const, expression: { variable: "value" } },
  });
  const definition: StorageRecordIndex = {
    name: "items",
    prefix: "item/",
    identity: { kind: "thing", idField: "id", shorthandField: "label" },
    hierarchy: {
      idField: "id",
      parentField: "parent",
      labelField: "label",
      breadcrumbField: "breadcrumb",
      separator: " / ",
    },
    fields: {
      id: projected("id", "string"),
      label: projected("label", "string"),
      parent: projected("parent", "string"),
      title: projected("title", "string"),
      archived: projected("archived", "boolean"),
      category: projected("category", "string"),
      position: projected("position", "string"),
      created: projected("created", "number"),
      breadcrumb: { path: ["breadcrumb"], type: "string" },
    },
    countBy: ["archived", "category"],
    equality: ["id", "archived", "category", "parent"],
    orderBy: [{ field: "position", direction: "asc" }],
    alternateOrders: [
      [
        { field: "created", direction: "desc" },
        { field: "position", direction: "asc" },
      ],
    ],
  };
  try {
    const now = new Date().toISOString();
    await db
      .insert(schema.projects)
      .values({ id: owner.workbenchId, name: "Test", shorthand: "TEST", created_at: now, updated_at: now });

    for (let start = 0; start < 5000; start += 100) {
      await rows.commit({
        operationId: `rows-${start}`,
        edits: Array.from({ length: 100 }, (_, i): RecordEdit => {
          const n = start + i;
          return {
            recordId: `item/resource-${n}`,
            replace: {
              id: `resource-${n}`,
              title: `Scale ticket ${String(n).padStart(5, "0")}`,
              parent: n % 10 ? `resource-${n - (n % 10)}` : null,
              archived: false,
              category: ["backlog", "ready", "in-progress"][n % 3],
              position: String(n).padStart(8, "0"),
              created: 1795070000000,
            },
          };
        }),
      });
      await core.commit({
        operationId: `core-${start}`,
        edits: Array.from({ length: 100 }, (_, i): RecordEdit => {
          const n = start + i;
          return {
            recordId: `resource-${n}`,
            replace: {
              id: `resource-${n}`,
              extensionId: owner.extensionId,
              kind: "thing",
              prefix: "T",
              value: n + 1,
              aliases: [],
            },
          };
        }),
      });
    }
    await rows.defineIndexes([definition]);

    const where: StoragePredicate = {
      all: [
        { field: "archived", op: "eq", value: false },
        {
          any: [
            { field: "title", op: "textContains", value: "Scale ticket" },
            { field: "breadcrumb", op: "textContains", value: "Scale ticket" },
          ],
        },
      ],
    };
    const result = await rows.aggregate({ index: "items", where, groupBy: "category", groupLimit: 100 });
    expect(result.count).toBe(5000);
    expect(result.groups).toEqual([
      { value: "backlog", count: 1667 },
      { value: "in-progress", count: 1666 },
      { value: "ready", count: 1667 },
    ]);
  } finally {
    await connection.close();
  }
}, 30000);
