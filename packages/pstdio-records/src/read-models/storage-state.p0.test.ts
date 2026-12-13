import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { emptyRecord } from "../core/merge";
import { openStore, type Store } from "../store/store";
import { initializeReadModelState, readModelClock, validateReadModelClock } from "./storage-state";

const opened: { store: Store; home: string }[] = [];
const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), "ps1496-clock-"));
  const store = openStore({ path: join(home, "records.db"), schema: { "planner/ticket": {} } });
  opened.push({ store, home });
  initializeReadModelState(store.idx.db);
  store.idx.db
    .query("INSERT INTO rm_models(id,owner,fingerprint,definition,ready) VALUES(?,?,?,?,1)")
    .run("tickets", "planner", "owned-definition", "{}");
  store.idx.db.query("INSERT INTO rm_sources VALUES(?,?)").run("tickets", "planner/ticket");
  return store;
};

afterEach(async () => {
  for (const { store, home } of opened.splice(0)) {
    store.close();
    await rm(home, { recursive: true, force: true });
  }
});

test("a durable visible edit expires a read and admits its item for bounded projection", async () => {
  const store = await fixture();
  const at = readModelClock(store.idx.db);
  const record = { ...emptyRecord("planner:one", "planner/ticket"), val: { status: "ready" } };
  store.commit({ puts: [record] });
  await store.durable();
  expect(store.get(record.id)?.val.status).toBe("ready");
  expect(() => validateReadModelClock(store.idx.db, at)).toThrow("model_read_stale");
  expect(store.idx.db.query("SELECT item FROM rm_dirty WHERE model=?").all("tickets")).toEqual([{ item: record.id }]);
  expect(store.idx.db.query("SELECT ready FROM rm_models WHERE id=?").get("tickets")).toEqual({ ready: 0 });
});

test("a reset expires a read even when no replacement item is written", async () => {
  const store = await fixture();
  const at = readModelClock(store.idx.db);
  store.reset({});
  await store.durable();
  expect(() => validateReadModelClock(store.idx.db, at)).toThrow("model_read_stale");
  expect(store.idx.db.query("SELECT model FROM rm_resets").all()).toEqual([{ model: "tickets" }]);
});

test("a changed source kind invalidates its model while an unchanged declaration preserves the read", async () => {
  const store = await fixture();
  const at = readModelClock(store.idx.db);
  store.registerKinds({ "planner/ticket": {} });
  expect(() => validateReadModelClock(store.idx.db, at)).not.toThrow();
  store.registerKinds({ "planner/ticket": { indexes: [["status", "position"]] } });
  expect(() => validateReadModelClock(store.idx.db, at)).toThrow("model_read_stale");
  expect(store.idx.db.query("SELECT model FROM rm_resets").all()).toEqual([{ model: "tickets" }]);
});

test("metadata-only staging does not expire a read or start a source rebuild", async () => {
  const store = await fixture();
  const at = readModelClock(store.idx.db);
  store.commit({ stagedAdd: [{ owner: "planner", operation: "asset-stage", expected: [] }] });
  await store.durable();
  expect(() => validateReadModelClock(store.idx.db, at)).not.toThrow();
  expect(store.idx.db.query("SELECT model FROM rm_dirty").all()).toEqual([]);
  expect(store.idx.db.query("SELECT model FROM rm_resets").all()).toEqual([]);
});

test("reopen expires process-bound reads without discarding the durable model frontier", async () => {
  const store = await fixture();
  const at = readModelClock(store.idx.db);
  store.idx.db.query("INSERT INTO rm_dirty VALUES(?,?,?)").run("tickets", "planner:pending", 1);
  store.close();
  const reopened = openStore({ path: store.path, schema: { "planner/ticket": {} } });
  opened.find((entry) => entry.store === store)!.store = reopened;
  expect(() => validateReadModelClock(reopened.idx.db, at)).toThrow("model_read_stale");
  expect(reopened.idx.db.query("SELECT item FROM rm_dirty WHERE model=?").all("tickets")).toEqual([
    { item: "planner:pending" },
  ]);
});

test("derived publication is committed before returning without inventing a source edit", async () => {
  const store = await fixture();
  const reader = new Database(store.path, { readonly: true });
  try {
    const at = readModelClock(store.idx.db);
    const result = store.readModelPlan(() => {
      store.idx.db.query("UPDATE rm_models SET cursor=? WHERE id=?").run("published", "tickets");
      return "complete";
    });
    expect(result).toBe("complete");
    expect(reader.query("SELECT cursor FROM rm_models WHERE id=?").get("tickets")).toEqual({
      cursor: "published",
    });
    expect(() => validateReadModelClock(store.idx.db, at)).not.toThrow();
  } finally {
    reader.close();
  }
});

test("failed or asynchronous derived preparation cannot leave a partial publication", async () => {
  const store = await fixture();
  expect(() =>
    store.readModelPlan(() => {
      store.idx.db.query("UPDATE rm_models SET cursor='partial' WHERE id='tickets'").run();
      throw new Error("preparation failed");
    }),
  ).toThrow("preparation failed");
  expect(() =>
    store.readModelPlan(() => {
      store.idx.db.query("UPDATE rm_models SET cursor='asynchronous' WHERE id='tickets'").run();
      return Promise.resolve();
    }),
  ).toThrow("Store planning must be synchronous");
  expect(store.idx.db.query("SELECT cursor FROM rm_models WHERE id=?").get("tickets")).toEqual({ cursor: "" });
});

test("derived plans reject reentrancy and closed admission before invoking their work", async () => {
  const store = await fixture();
  let invoked = false;
  expect(() =>
    store.plan("commit", () => {
      store.readModelPlan(() => {
        invoked = true;
      });
      return { batch: {}, value: undefined };
    }),
  ).toThrow("Reentrant records mutation");
  store.close();
  expect(() =>
    store.readModelPlan(() => {
      invoked = true;
    }),
  ).toThrow("Records file is closed");
  expect(invoked).toBe(false);
});
