import { expect, test } from "bun:test";
import type { RecordEdit, StorageRecordIndex } from "pst-sync-contracts";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import * as schema from "../../db/sqlite/tables";
import { createDocumentStorageDBService } from "./document-storage";
import { defineRecordIndexes } from "./record-index-definition";

test("canonical filtered counts match the reference declaration", async () => {
  const connection = createDb({ path: ":memory:" });
  const db = connection.db;
  const owner = { workbenchId: crypto.randomUUID(), extensionId: "membership.example" };
  const store = createDocumentStorageDBService(db);
  const rows = store.open({ owner }).records;
  const core = store.open({ owner: { ...owner, extensionId: "pstdio" } }).records;
  const definition: StorageRecordIndex = {
    name: "items",
    prefix: "item/",
    identity: { kind: "thing", idField: "id", shorthandField: "label" },
    fields: {
      id: { path: ["id"], type: "string" },
      label: { path: ["label"], type: "string" },
      category: {
        path: ["category"],
        type: "string",
        derive: { kind: "expression", expression: { variable: "value" } },
      },
      title: { path: ["title"], type: "string" },
    },
    countBy: ["category"],
  };
  try {
    const now = new Date().toISOString();
    await db
      .insert(schema.projects)
      .values({ id: owner.workbenchId, name: "Test", shorthand: "TEST", created_at: now, updated_at: now });
    for (let start = 0; start < 300; start += 100) {
      await rows.commit({
        operationId: `rows-${start}`,
        edits: Array.from({ length: 100 }, (_, i): RecordEdit => {
          const id = `resource-${start + i}`;
          return {
            recordId: `item/${id}`,
            replace: { id, title: "Matches the supported substring", category: "active" },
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
    await defineRecordIndexes(db, owner, [definition, { ...definition, name: "reference", countBy: undefined }]);
    await rows.query({ index: "items", fields: ["id"], limit: 1 });
    const counted = await rows.aggregate({
      index: "items",
      where: { field: "title", op: "textContains", value: "supported substring" },
      fingerprint: ["id"],
    });
    expect(counted.count).toBe(300);
    expect(
      (
        await rows.aggregate({
          index: "reference",
          where: { field: "title", op: "textContains", value: "supported substring" },
          fingerprint: ["id"],
        })
      ).count,
    ).toBe(counted.count);
    const select = { fields: ["id"], limit: 5 };
    expect((await rows.query({ index: "items", ...select })).records.map(({ fields }) => fields.id)).toEqual(
      (await rows.query({ index: "reference", ...select })).records.map(({ fields }) => fields.id),
    );
  } finally {
    await connection.close();
  }
}, 30000);
