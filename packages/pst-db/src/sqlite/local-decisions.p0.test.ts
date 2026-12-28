import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSyncSpace } from "pst-sync/encryption";
import { createRelay } from "../services/extension-storage/record-stream-relay.fixture";
import { openRecordStore } from "./record-store";

const scope = { accountId: "account", extensionId: "local.cards", workbenchId: "p" };
const seed = { operationId: "one", edits: [{ recordId: "r", replace: { title: "first", status: "ready" } }] };
function setup() {
  const root = mkdtempSync(join(tmpdir(), "local-decisions-"));
  const path = join(root, "owner.sqlite");
  const open = (authority: "local" | "relay" = "local") =>
    openRecordStore({
      scope,
      path,
      authority,
      layout: "cards",
      project: (value, id) => ({ position: id, group: "all", fields: value }),
      verifyComplete: async () => {
        throw Error("unexpected asset");
      },
    });
  return {
    path,
    open,
    [Symbol.dispose]() {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
test("a never-joined owner commits the canonical record and retry decision without a relay queue", async () => {
  using f = setup();
  let revision = "";
  {
    using db = f.open();
    const save = await db.commands.commit(seed);
    expect(save.state).toBe("saved-locally");
    expect(db.pending(1)).toEqual([]);
    revision = (await db.read("r")).revision;
    expect(await db.commands.commit(seed)).toEqual(save);
    expect((await db.read("r")).revision).toBe(revision);
    expect(() => f.open("relay")).toThrow();
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: "account",
      keys: [{ generation: 1, secret: "A".repeat(43) }],
    });
    await expect(db.stream({ epoch: "shared", space, relay: createRelay().relay })).rejects.toThrow("local");
  }
  using db = f.open();
  expect((await db.read("r")).revision).toBe(revision);
  expect(await db.commands.outcome("one")).toMatchObject({ state: "saved-locally" });
  await expect(db.commit({ ...seed, edits: [{ recordId: "r", deleted: true }] })).rejects.toThrow("reused");
  using peer = f.open();
  await Promise.all([
    db.commit({ operationId: "two", edits: [{ recordId: "r", set: { "/title": "updated" } }] }),
    peer.commit({ operationId: "three", edits: [{ recordId: "r", set: { "/status": "done" } }] }),
  ]);
  const stale = {
    operationId: "four",
    edits: [{ recordId: "r", expectedRevision: revision, set: { "/title": "old" } }],
  };
  expect(await db.commands.commit(stale)).toMatchObject({ state: "refused" });
  expect(await peer.commands.commit(stale)).toMatchObject({ state: "refused" });
  expect((await peer.read("r")).value).toEqual({ title: "updated", status: "done" });
  expect(db.page(1).rows[0]?.fields).toEqual({ title: "updated", status: "done" });
  using sql = new Database(f.path, { readonly: true });
  for (const [name, count] of [
    ["operations", 4],
    ["decisions", 4],
    ["touches", 0],
    ["originals", 0],
  ] as const)
    expect(sql.query(`SELECT count(*) n FROM ${name}`).get()).toEqual({ n: count });
  expect(sql.query("SELECT count(*) n FROM operations WHERE envelope IS NOT NULL").get()).toEqual({ n: 0 });
});
test("a failed projection rolls back the local decision, intent and record together", async () => {
  using f = setup();
  using db = f.open();
  using sql = new Database(f.path);
  sql.exec("CREATE TRIGGER reject BEFORE INSERT ON projection BEGIN SELECT RAISE(ABORT,'interrupted'); END");
  await expect(db.commit(seed)).rejects.toThrow("interrupted");
  expect(await db.commands.outcome("one")).toBeUndefined();
  expect((await db.read("r")).exists).toBe(false);
  sql.exec("DROP TRIGGER reject");
  expect(await db.commit(seed)).toEqual({ state: "accepted" });
  expect(db.pending(1)).toEqual([]);
});
test("a relay owner with unsent work cannot reopen as locally authoritative", async () => {
  using f = setup();
  using db = f.open("relay");
  await db.commit(seed);
  expect(() => f.open()).toThrow();
  expect(db.pending(1)).toHaveLength(1);
});

test("process exit before local publication leaves a retryable operation after restart", async () => {
  using f = setup();
  const modulePath = join(import.meta.dir, "record-store.ts");
  const child = Bun.spawn(
    [
      process.execPath,
      "-e",
      `
 import {openRecordStore} from ${JSON.stringify(modulePath)}
 const db=openRecordStore({scope:${JSON.stringify(scope)},path:${JSON.stringify(f.path)},authority:"local",layout:"cards",project:()=>process.exit(41),verifyComplete:async()=>{throw Error("unexpected asset")}})
 await db.commit(${JSON.stringify(seed)})
 `,
    ],
    { stdout: "ignore", stderr: "inherit" },
  );
  expect(await child.exited).toBe(41);
  using reopened = f.open();
  expect(await reopened.commands.outcome("one")).toBeUndefined();
  expect(reopened.page(1).rows).toEqual([]);
  expect((await reopened.read("r")).exists).toBe(false);
  expect(await reopened.commit(seed)).toEqual({ state: "accepted" });
  expect(reopened.pending(1)).toEqual([]);
});

test("a pending observation from another owner cannot be finalized locally", async () => {
  using local = setup();
  using remote = setup();
  using writer = remote.open("relay");
  using db = local.open();
  await db.commit(seed);
  await writer.commit(seed);
  const pending = await writer.read("r");
  const foreign = {
    operationId: "foreign",
    edits: [{ recordId: "r", expectedRevision: pending.revision, set: { "/title": "other" } }],
  };
  await expect(db.commit(foreign)).rejects.toThrow("dependency");
  expect(await db.commands.outcome("foreign")).toBeUndefined();
  expect((await db.read("r")).value).toEqual(seed.edits[0]!.replace);
});

test("an edit skipped on a deleted ticket cannot come back after restore", async () => {
  using f = setup();
  const old = { operationId: "old", edits: [{ recordId: "r", set: { "/title": "old" } }] };
  {
    using db = f.open();
    await db.commit(seed);
    await db.commit({ operationId: "delete", edits: [{ recordId: "r", deleted: true }] });
    expect(await db.commit(old)).toEqual({ state: "accepted" });
    expect(db.page(1).rows).toEqual([]);
    await db.commit({
      operationId: "restore",
      edits: [{ recordId: "r", deleted: false, replace: { title: "restored" } }],
    });
  }
  using reopened = f.open();
  expect(await reopened.commit(old)).toEqual({ state: "accepted" });
  await expect(reopened.commit({ ...old, edits: [{ recordId: "r", deleted: true }] })).rejects.toThrow("reused");
  expect((await reopened.read("r")).value).toEqual({ title: "restored" });
  using sql = new Database(f.path, { readonly: true });
  expect(sql.query("SELECT skipped IS NOT NULL AS saved FROM decisions WHERE id='old'").get()).toEqual({ saved: 1 });
});

test("authority must be a supported literal before opening the owner", () => {
  using f = setup();
  using db = f.open();
  expect(() => Reflect.apply(f.open, null, [["local"]])).toThrow("authority");
  expect(db.pending(1)).toEqual([]);
});
