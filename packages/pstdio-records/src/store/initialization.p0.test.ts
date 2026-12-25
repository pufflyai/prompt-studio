import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "./store";

test("failed initial declarations leave no partially provisioned record schema and release the file", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-initialization-"));
  const path = join(root, "records.db");
  const reader = new Database(path, { create: true });
  let reopened: ReturnType<typeof openStore> | undefined;
  try {
    expect(() => openStore({ path, schema: { unqualified: {} } })).toThrow("owner-qualified");
    expect(reader.query("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'").all()).toEqual([]);
    reopened = openStore({ path, schema: { "example/item": { indexes: [["/rank"]] } } });
    reopened.commit({
      puts: [
        {
          id: "record",
          kind: "example/item",
          val: { rank: 1 },
          canon: null,
          stamps: { "/rank": [1, "device"] },
          rev: 1,
          deleted: false,
          vdeleted: false,
        },
      ],
    });
    await reopened.durable();
    expect(reopened.get("record")?.val.rank).toBe(1);
  } finally {
    try {
      reopened?.close();
    } finally {
      try {
        reader.close();
      } finally {
        await rm(root, { force: true, recursive: true });
      }
    }
  }
});

test("a failed declaration reopen retains existing durable records and indexes", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-initialization-existing-"));
  const path = join(root, "records.db");
  const schema = { "example/item": { indexes: [["/rank"]] } };
  let store: ReturnType<typeof openStore> | undefined;
  try {
    store = openStore({ path, schema });
    store.commit({
      puts: [
        {
          id: "retained",
          kind: "example/item",
          val: { rank: 7 },
          canon: null,
          stamps: { "/rank": [1, "device"] },
          rev: 1,
          deleted: false,
          vdeleted: false,
        },
      ],
    });
    await store.durable();
    const meta = store.meta();
    store.close();
    store = undefined;
    expect(() => openStore({ path, schema: { ...schema, unqualified: {} } })).toThrow("owner-qualified");
    store = openStore({ path, schema: {} });
    expect(store.get("retained")?.val.rank).toBe(7);
    expect(store.schema).toEqual(schema);
    expect(store.meta()).toEqual(meta);
    expect(store.idx.explain({ kind: "example/item", orderBy: "/rank", limit: 1 }).join(" ")).toContain("ixk_");
  } finally {
    try {
      store?.close();
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  }
});
