import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Asset, Json } from "pst-sync-contracts";
import { openRecordStore } from "./record-store";

const scope = { accountId: "account", workbenchId: "project", extensionId: "extension" };
const project = (value: Json) => {
  const data = value as { position: string; status: string; name: string };
  if (!data.position) throw Error("missing position");
  return { position: data.position, group: data.status, fields: { name: data.name } };
};
const setup = () => {
  const root = mkdtempSync(join(tmpdir(), "sqlite-owner-"));
  const path = join(root, "store.sqlite");
  const options = {
    scope,
    path,
    project,
    layout: "cards/1",
    verifyComplete: async (assets: Asset[]) => {
      if (assets.length) throw Error("missing asset");
    },
  };
  const open = () => openRecordStore(options);
  const db = open();
  return {
    path,
    db,
    options,
    open,
    [Symbol.dispose]() {
      db.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
};
const create = {
  operationId: "create",
  edits: ["b", "a", "c"].map((recordId) => ({ recordId, replace: { position: "1", name: recordId, status: "open" } })),
};

test("a bounded page, group counts and revision move together across disk reopen", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  const first = db.page(2);
  expect(first.rows.map((r) => r.id)).toEqual(["a", "b"]);
  expect(first.groups).toEqual([{ group: "open", count: 3 }]);
  expect(db.page(2, first.next).rows.map((r) => r.id)).toEqual(["c"]);
  const observed = await db.read("c");
  await db.commit({
    operationId: "move",
    edits: [
      {
        recordId: "c",
        expectedRevision: observed.revision,
        set: { "/position": "0", "/status": "closed", "/name": "changed" },
      },
      { recordId: "a", deleted: true },
    ],
  });
  expect(() => db.page(2, first.next)).toThrow("stale");
  db.close();
  using reader = fixture.open();
  expect(reader.page(2).rows).toEqual([
    { id: "c", fields: { name: "changed" } },
    { id: "b", fields: { name: "b" } },
  ]);
  expect(reader.page(1).groups).toEqual([
    { group: "closed", count: 1 },
    { group: "open", count: 1 },
  ]);
  expect((await reader.read("a")).deleted).toBe(true);
  expect(await reader.commit(create)).toEqual({ state: "pending" });
  expect(reader.pending(10).map((operation) => operation.operationId)).toEqual(["create", "move"]);
  await expect(reader.commit({ ...create, edits: [create.edits[0]] })).rejects.toThrow("reused");
  expect(() => reader.page(501)).toThrow();
});

test("a failed projection or missing asset leaves neither partial edits nor a pending group", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  const before = db.page(3);
  await expect(
    db.commit({
      operationId: "bad projection",
      edits: [
        { recordId: "a", deleted: true },
        { recordId: "bad", replace: { name: "missing" } },
      ],
    }),
  ).rejects.toThrow("missing position");
  const asset = { sha256: "a".repeat(64), mediaType: "text/plain", byteLength: 3 };
  await expect(
    db.commit({
      operationId: "bad asset",
      edits: [
        { recordId: "a", deleted: true },
        { recordId: "b", asset },
      ],
    }),
  ).rejects.toThrow("missing asset");
  expect(db.page(3)).toEqual(before);
  expect(db.pending(10)).toHaveLength(1);
});

test("two handles cannot both commit a conditional change at the same revision", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  using other = fixture.open();
  const expectedRevision = (await db.read("a")).revision;
  const write = (store: typeof db, name: string) =>
    store.commit({ operationId: name, edits: [{ recordId: "a", expectedRevision, set: { "/name": name } }] });
  const results = await Promise.all([write(db, "one"), write(other, "two")]);
  expect(results.map((x) => x.state).sort()).toEqual(["pending", "refused"]);
  expect(db.page(2)).toEqual(other.page(2));
  expect(db.pending(10)).toHaveLength(2);
});

test("a file cannot be reopened as a different owner, layout or unknown schema", async () => {
  using fixture = setup();
  fixture.db.close();
  const { options } = fixture;
  expect(() => openRecordStore({ ...options, scope: { ...scope, accountId: "other" } })).toThrow("owner");
  expect(() => openRecordStore({ ...options, layout: "other" })).toThrow("layout");
  const file = new Database(fixture.path);
  file.exec("pragma user_version=999");
  file.close();
  expect(fixture.open).toThrow("version");
});

test("projection upgrades either replace the entire layout or leave the prior view usable", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  await db.commit(create);
  const original = db.page(2);
  expect(() =>
    openRecordStore({
      ...options,
      layout: "cards/2",
      upgradeFrom: "cards/1",
      project: () => {
        throw Error("bad upgrade");
      },
    }),
  ).toThrow("bad upgrade");
  expect(db.page(2)).toEqual(original);
  using upgraded = openRecordStore({
    ...options,
    layout: "cards/2",
    upgradeFrom: "cards/1",
    project: (value) => ({ ...project(value), group: "new group" }),
  });
  expect(upgraded.page(2).groups).toEqual([{ group: "new group", count: 3 }]);
  expect(() => upgraded.page(2, original.next)).toThrow("stale");
  expect(() => db.page(2)).toThrow("layout");
  expect(() => db.selection.aggregate({ select: () => "null" }, 1)).toThrow("layout");
  expect(() => db.selection.ordered(() => "null", "$.instant", 1)).toThrow("layout");
  await expect(db.commit({ operationId: "old", edits: [{ recordId: "a", deleted: true }] })).rejects.toThrow("layout");
  expect(upgraded.pending(10)).toHaveLength(1);
});

test("abrupt process exit during a group retains only the previous durable commit", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  await db.commit(create);
  const before = db.page(3);
  db.close();
  const script = `
 import {openRecordStore} from "./record-store";
 const db=openRecordStore({
   ...JSON.parse(process.env.CHILD_OPTIONS),
   verifyComplete:async()=>{},
   project:()=>process.exit(37),
 });
 await db.commit({operationId:"interrupted",edits:[{recordId:"a",deleted:true},{recordId:"b",set:{"/name":"new"}}]});
 `;
  const child = Bun.spawnSync([process.execPath, "-e", script], {
    cwd: import.meta.dir,
    env: { ...process.env, CHILD_OPTIONS: JSON.stringify(options) },
  });
  expect(child.exitCode).toBe(37);
  using reader = fixture.open();
  expect(reader.page(3)).toEqual(before);
  expect(reader.pending(10)).toHaveLength(1);
});

test("the prior page remains readable while an asset is checked", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  await db.commit(create);
  const before = db.page(3);
  const asset = { sha256: "c".repeat(64), mediaType: "text/plain", byteLength: 1 };
  let seen = false;
  using writer = openRecordStore({
    ...options,
    verifyComplete: async (assets) => {
      expect(assets).toEqual([asset]);
      expect(db.page(3)).toEqual(before);
      seen = true;
    },
  });
  await writer.commit({
    operationId: "asset",
    edits: [
      { recordId: "a", asset },
      { recordId: "c", deleted: true },
    ],
  });
  expect(seen).toBe(true);
  expect((await writer.read("a")).asset).toEqual(asset);
  expect(db.page(3).rows).toHaveLength(2);
});

test("a tombstone cannot hide a new missing reference or oversized value", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  const before = db.page(3);
  const asset = { sha256: "f".repeat(64), mediaType: "image/png", byteLength: 43 };
  const sibling = { recordId: "b", deleted: true };
  await expect(
    db.commit({
      operationId: "lost asset",
      edits: [sibling, { recordId: "a", deleted: true, asset }],
    }),
  ).rejects.toThrow("missing asset");
  await expect(
    db.commit({
      operationId: "too large",
      edits: [sibling, { recordId: "a", deleted: true, replace: "x".repeat(262144) }],
    }),
  ).rejects.toThrow("limit");
  expect(db.page(3)).toEqual(before);
  expect(db.pending(10)).toHaveLength(1);
});

test("an unrelated edit cannot restart asset verification", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  await db.commit(create);
  let checks = 0;
  using other = openRecordStore({
    ...options,
    verifyComplete: async () => {
      if (++checks > 1) throw Error("unnecessary repeat");
      await db.commit({ operationId: "other", edits: [{ recordId: "c", deleted: true }] });
    },
  });
  const asset = { sha256: "b".repeat(64), mediaType: "image/png", byteLength: 1 };
  await other.commit({ operationId: "slow", edits: [{ recordId: "a", asset }] });
  expect(checks).toBe(1);
  expect(db.pending(10).map((operation) => operation.operationId)).toEqual(["create", "other", "slow"]);
  expect((await db.read("a")).asset).toEqual(asset);
});

test("readers see the previous snapshot while a second projection is being written", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  await db.commit(create);
  const before = db.page(3);
  let writes = 0;
  using writer = openRecordStore({
    ...options,
    project: (value) => {
      if (++writes === 2) expect(db.page(3)).toEqual(before);
      return project(value);
    },
  });
  await writer.commit({
    operationId: "pair",
    edits: ["b", "a"].map((recordId) => ({ recordId, set: { "/name": "new" } })),
  });
  expect(writes).toBe(2);
  expect(
    db
      .page(3)
      .rows.slice(0, 2)
      .map((row) => row.fields),
  ).toEqual([{ name: "new" }, { name: "new" }]);
});

function restoreEarlierIndex(path: string, overflow = false) {
  const legacy = new Database(path);
  legacy.exec(
    "DROP INDEX pending; DROP TABLE stream; DROP TABLE decisions; DROP TABLE touches; DROP TABLE originals; DROP TRIGGER added; DROP TRIGGER removed; DROP TRIGGER moved; DROP TABLE counts; CREATE INDEX counts ON projection(category); PRAGMA user_version=1",
  );
  if (overflow) legacy.run("UPDATE projection SET category=id");
  legacy.close();
}

test("overflowing the group limit rolls back edits and layout upgrades", async () => {
  using fixture = setup();
  const { db, options } = fixture;
  const edits = Array.from({ length: 501 }, (_, n) => ({
    recordId: String(n),
    replace: { position: "1", name: String(n), status: String(n) },
  }));
  edits[500]!.replace.status = "0";
  await db.commit({ operationId: "categories", edits });
  const before = db.page(1);
  expect(before.groups).toHaveLength(500);
  await expect(
    db.commit({ operationId: "overflow", edits: [{ recordId: "500", set: { "/status": "500" } }] }),
  ).rejects.toThrow("group limit");
  expect(db.page(1)).toEqual(before);
  expect(() =>
    openRecordStore({
      ...options,
      layout: "cards/2",
      upgradeFrom: "cards/1",
      project: (value, id) => ({ ...project(value), group: id }),
    }),
  ).toThrow("group limit");
  expect(db.page(1)).toEqual(before);
  expect(db.pending(10)).toHaveLength(1);
  db.close();
  restoreEarlierIndex(options.path, true);
  expect(fixture.open).toThrow("group limit");
  using corrected = openRecordStore({
    ...options,
    layout: "cards/2",
    upgradeFrom: "cards/1",
    project: (value) => ({ ...project(value), group: "all" }),
  });
  expect(corrected.page(1).groups).toEqual([{ group: "all", count: 501 }]);
});

test("upgrading the earlier status index builds totals for existing records once", async () => {
  using fixture = setup();
  const { db, path } = fixture;
  await db.commit(create);
  const before = db.page(3);
  db.close();
  restoreEarlierIndex(path);
  using reader = fixture.open();
  expect(reader.page(3)).toEqual(before);
  await reader.commit({ operationId: "remove", edits: [{ recordId: "b", deleted: true }] });
  using reopened = fixture.open();
  expect(reopened.page(1).groups).toEqual([{ group: "open", count: 2 }]);
});

test("filtering a projected group respects the page boundary and the revision", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  await db.commit({ operationId: "move", edits: [{ recordId: "b", set: { "/status": "done" } }] });
  const first = db.page(1, undefined, "open");
  expect(first.rows.map((row) => row.id)).toEqual(["a"]);
  expect(db.page(1, first.next, "open").rows.map((row) => row.id)).toEqual(["c"]);
  expect(db.page(3, undefined, "missing").rows).toEqual([]);
  expect(() => db.page(1, first.next, "done")).toThrow("stale");
});

test("two connected command handles cannot both compare and save the same observation", async () => {
  using fixture = setup();
  const { db } = fixture;
  await db.commit(create);
  using second = fixture.open();
  const expectedRevision = (await db.read("a")).revision;
  const edits = (name: string) => ({
    operationId: name,
    edits: [{ recordId: "a", expectedRevision, set: { "/name": name } }],
  });
  const results = await Promise.all([
    db.commands.commitIfCurrent(edits("one")),
    second.commands.commitIfCurrent(edits("two")),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const saved = results.find(Boolean)!;
  expect((await db.read("a")).value).toMatchObject({ name: saved.operationId });
  expect(await second.commands.commitIfCurrent(edits(saved.operationId))).toEqual(saved);
  expect(db.pending(10)).toHaveLength(2);
});

test("a throwing listener cannot turn a durable save into a failed command", async () => {
  using fixture = setup();
  const { commands } = fixture.db;
  commands.watch(() => {
    throw Error("broken listener");
  });
  const received: string[][] = [];
  commands.watch((ids) => received.push(ids));
  await commands.commit(create);
  expect(received).toEqual([["b", "a", "c"]]);
});
