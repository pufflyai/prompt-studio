import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import { openStore } from "pstdio-records";
import type { ProjectsRouteDeps } from "../../features/projects/deps";
import {
  listRecoveryPointsHandler,
  listRecoveryPointsRoute,
  restoreProjectHandler,
  restoreProjectRoute,
} from "../../features/projects/endpoints/recovery";
import { createSqliteRecordsFixture } from "./../../test-utils/sqlite-records.fixture";
import type { AppBindings } from "../../types";
import { privateRecordSpace } from "../core-records/preferences-store";
import { readSlots, rotateRecovery } from "./recovery-files";
import { createAppRecordsServices } from "./service";
import { privateFile } from "./space-file";

const start = new Date("2026-11-18T12:23:00.000Z");
const at = (hours: number) => new Date(start.getTime() + hours * 3600000);
test("SQLite points rotate offline and retain the correct private space and historical extension set", async () => {
  const home = mkdtempSync(join(tmpdir(), "points-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const lease = {
    owner: { accountId: "account", managerOrigin: "https://manager.test" },
    signal: new AbortController().signal,
  };
  const input = {
    home,
    deviceId: "device",
    storageRoot: join(home, "storage"),
    local,
    privateOwner: async () => lease,
  };
  const userId = privateRecordSpace(lease).namespace;
  let manager = createAppRecordsServices(input);
  const scope = { projectId: "p", ownerId: "example.notes" };
  const root = join(home, "records", "p", "recovery");
  const snapshots = () => readdirSync(root).filter((name) => name.startsWith("point-"));
  try {
    await manager.records.registerKinds({ ...scope, kinds: { note: { text: ["/body"] } } });
    const owner = manager.records.forOwner(scope);
    await owner.commit({ operationId: "create", edits: [{ id: "note", kind: "note", replace: { body: "written" } }] });
    const personal = manager.records.forOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId } });
    await personal.commit({
      operationId: "personal",
      edits: [{ id: "private", kind: "seen", replace: { value: "mine" } }],
    });
    expect(await manager.recovery.projects()).toEqual([]);
    await Promise.all([manager.recovery.capture("p", start), manager.recovery.capture("p", start)]);
    expect(snapshots()).toHaveLength(1);
    const point = join(root, snapshots()[0]!);
    const backup = openStore({ path: join(point, privateFile(userId)), schema: {} });
    try {
      expect(backup.get("core:private")?.val.value).toBe("mine");
    } finally {
      backup.close();
    }
    await owner.commit({ operationId: "remove", edits: [{ id: "note", kind: "note", delete: true }] });
    await manager.records.close();
    manager = createAppRecordsServices(input);
    expect(await manager.recovery.projects()).toEqual(["p"]);
    mkdirSync(join(root, "point-68d9c13a-6094-420d-a2be-08c4afb5be95"));
    await manager.recovery.capture("p", at(1));
    expect(snapshots()).toHaveLength(2);
    expect(await manager.recovery.list("p")).toEqual(
      ([1, 12, 24] as const).map((hours) => ({
        hours,
        capturedAt: at(hours === 1 ? 1 : 0).toISOString(),
        extensions: hours === 1 ? [] : ["example.notes"],
      })),
    );
    await manager.recovery.capture("p", at(12));
    expect(snapshots()).toHaveLength(2);
    await manager.recovery.capture("p", at(24));
    expect(snapshots()).toHaveLength(1);
    expect((await manager.recovery.list("p")).map((p) => p.capturedAt)).toEqual(Array(3).fill(at(24).toISOString()));
    writeFileSync(join(root, "points.json"), "invalid");
    await expect(manager.recovery.capture("p", at(25))).rejects.toThrow();
    expect(snapshots()).toHaveLength(1);
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("disk exhaustion drops the shorter and longer slots without sacrificing the prior 12-hour point", async () => {
  const root = mkdtempSync(join(tmpdir(), "slots-"));
  const write = async (dir: string) => {
    writeFileSync(join(dir, "project.db"), "snapshot");
    return undefined;
  };
  const full = async () => {
    throw Object.assign(new Error("No space left"), { code: "ENOSPC" });
  };
  try {
    await rotateRecovery(root, start, write);
    await rotateRecovery(root, at(1), write);
    const previous = readSlots(root).find((slot) => slot.hours === 12);
    await expect(rotateRecovery(root, at(12), full)).rejects.toThrow("No space");
    expect(readSlots(root)).toEqual([previous!]);
    expect(readdirSync(root).filter((name) => name.startsWith("point-"))).toEqual([previous!.directory]);
    let calls = 0;
    await rotateRecovery(root, at(12), async (dir) => (++calls === 1 ? full() : write(dir)));
    expect(readSlots(root)).toEqual([expect.objectContaining({ hours: 12, capturedAt: at(12).toISOString() })]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("restore replaces the selected point with an undo copy and replays shared edits without resurrecting tombstones", async () => {
  const home = mkdtempSync(join(tmpdir(), "restore-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const manager = createAppRecordsServices({ home, deviceId: "device", storageRoot: join(home, "storage"), local });
  const { records, recovery } = manager;
  try {
    const scope = { projectId: "p", ownerId: "example.notes" };
    const other = { ...scope, ownerId: "example.other" };
    const kinds = { note: { text: ["/body"], refs: "links" } };
    for (const target of [scope, other]) await records.registerKinds({ ...target, kinds });
    const owner = records.forOwner(scope);
    const body = "あ".repeat(500000);
    const asset = await records
      .forAssets(scope)
      .stage({ operationId: "original-attachment", source: new Blob(["x".repeat(1500000)], { type: "text/plain" }) });
    await owner.commit({
      operationId: "original",
      edits: [
        { id: "one", kind: "note", replace: { body, links: { "depends:two": true } } },
        { id: "two", kind: "note", replace: { body: "deleted", file: { $asset: asset } } },
      ],
    });
    await recovery.capture("p", start);
    const point = { hours: 1 as const, capturedAt: start.toISOString(), extensionId: scope.ownerId };
    await owner.commit({
      operationId: "change",
      edits: [
        { id: "one", kind: "note", replace: { body: "changed" } },
        { id: "two", kind: "note", delete: true },
        { id: "three", kind: "note", replace: { body: "new" } },
      ],
    });
    await records
      .forOwner(other)
      .commit({ operationId: "different", edits: [{ id: "one", kind: "note", replace: { body: "other" } }] });
    const bytes = createAssetBytesStorage(join(home, "storage"));
    const byteOwner = { workbenchId: "p", extensionId: scope.ownerId };
    await bytes.removeVersion(byteOwner, asset);
    await expect(bytes.verify(byteOwner, asset)).rejects.toThrow();
    await expect(recovery.restore("p", { ...point, extensionId: "example.unknown" })).rejects.toThrow("no data");
    const root = join(home, "records", "p", "recovery");
    const directory = join(root, readSlots(root)[0]!.directory, "project.db.assets");
    const saved = join(directory, readdirSync(directory)[0]!);
    const original = readFileSync(saved);
    expect(original.length).toBe(asset.byteLength);
    writeFileSync(saved, Buffer.alloc(original.length));
    await expect(recovery.restore("p", point)).rejects.toThrow("Restore could not be completed");
    expect((await owner.get("one"))?.value.body).toBe("changed");
    await expect(bytes.verify(byteOwner, asset)).rejects.toThrow();
    writeFileSync(saved, original);
    expect(await recovery.restore("p", point)).toEqual({ extensions: [scope.ownerId], records: 3 });
    expect((await owner.get("one"))?.value.body === body).toBe(true);
    const revived = (await owner.query({ kind: "note", limit: 10 })).rows.find((row) => row.value.body === "deleted")!;
    expect(revived.value.file).toEqual({ $asset: asset });
    await bytes.verify(byteOwner, asset);
    expect((await owner.get("one"))?.value.links).toEqual({ [`depends:${revived.id}`]: true });
    expect(await owner.get("two")).toBeUndefined();
    expect(await owner.get("three")).toBeUndefined();
    expect((await owner.query({ kind: "note", limit: 10 })).rows.some((row) => row.value.body === "deleted")).toBe(
      true,
    );
    expect((await records.forOwner(other).get("one"))?.value.body).toBe("other");
    await expect(recovery.restore("p", point)).rejects.toThrow("changed");
    const undo = (await recovery.list("p"))[0]!;
    expect(undo.capturedAt).not.toBe(point.capturedAt);
    expect(await recovery.restore("p", { hours: undo.hours, capturedAt: undo.capturedAt })).toEqual({
      extensions: [scope.ownerId],
      records: 3,
    });
    expect((await owner.get("one"))?.value.body).toBe("changed");
    expect((await owner.query({ kind: "note", limit: 10 })).rows.map((row) => row.value.body).sort()).toEqual([
      "changed",
      "new",
    ]);
  } finally {
    await records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("Records recovery routes refuse a swapped database and check the capture before replacing live items", async () => {
  const home = mkdtempSync(join(tmpdir(), "restore-api-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  const manager = createAppRecordsServices({ home, deviceId: "device", storageRoot: join(home, "storage"), local });
  try {
    for (const id of ["a", "b"]) {
      local.projects.create({ id, name: id });
      const scope = { projectId: id, ownerId: "example.notes" };
      await manager.records.registerKinds({ ...scope, kinds: { note: {} } });
      await manager.records
        .forOwner(scope)
        .commit({ operationId: "seed", edits: [{ id: "one", kind: "note", replace: { title: id } }] });
      await manager.recovery.capture(id, start);
    }
    const owner = manager.records.forOwner({ projectId: "a", ownerId: "example.notes" });
    await owner.commit({ operationId: "change", edits: [{ id: "one", kind: "note", replace: { title: "live" } }] });
    const events: string[] = [];
    const deps = {
      extensionApiMode: recordsExtensionApi,
      recordsRecovery: manager.recovery,
      projectService: { get: (id: string) => local.projects.get(id) },
      eventBus: { emit: (table: string) => events.push(table) },
    } as unknown as ProjectsRouteDeps;
    const app = new OpenAPIHono<AppBindings>();
    app.openapi(listRecoveryPointsRoute, listRecoveryPointsHandler(deps));
    app.openapi(restoreProjectRoute, restoreProjectHandler(deps));
    const list = await app.request("/projects/a/recovery-points");
    expect(list.status).toBe(200);
    const [{ hours, capturedAt }] = (await list.json()) as { hours: number; capturedAt: string }[];
    const restore = () =>
      app.request("/projects/a/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hours, capturedAt }),
      });
    const file = (id: string) => {
      const root = join(home, "records", id, "recovery");
      return join(root, readSlots(root)[0]!.directory, "project.db");
    };
    const a = file("a"),
      b = file("b");
    renameSync(a, `${a}.saved`);
    renameSync(b, a);
    expect((await restore()).status).toBe(409);
    expect((await owner.get("one"))?.value.title).toBe("live");
    expect(events).toHaveLength(0);
    renameSync(a, b);
    renameSync(`${a}.saved`, a);
    expect((await restore()).status).toBe(200);
    expect((await owner.get("one"))?.value.title).toBe("a");
    expect((await restore()).status).toBe(409);
    expect(events).toEqual(["extension_events"]);
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});

test("reopening a point repairs missing bytes even for unchanged records and only for the selected owner", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const storage = createAssetBytesStorage(join(f.home, "storage"));
    const owners = ["example.first", "example.second"];
    const seed = async (ownerId: string) => {
      const scope = { projectId: "p", ownerId };
      await f.records.registerKinds({ ...scope, kinds: { note: {} } });
      const asset = await f.records
        .forAssets(scope)
        .stage({ operationId: "attachment", source: new Blob(["retained"]) });
      const value = { embedded: [{ $asset: asset }, { $asset: asset }] };
      await f.records
        .forOwner(scope)
        .commit({ operationId: "save", edits: [{ id: "id", kind: "note", replace: value }] });
      return asset;
    };
    const asset = await seed(owners[0]!);
    await seed(owners[1]!);
    await f.recovery.capture("p", start);
    const root = join(f.home, "records", "p", "recovery");
    const slots = readSlots(root);
    expect(readdirSync(join(root, slots[0]!.directory, "project.db.assets"))).toHaveLength(2);
    const [a, b] = owners.map((extensionId) => ({ workbenchId: "p", extensionId }));
    await storage.removeVersion(a!, asset);
    await storage.removeVersion(b!, asset);
    await expect(f.recovery.capture("p", at(12))).rejects.toThrow();
    expect(readSlots(root)).toEqual(slots);
    await f.restart();
    const target = { hours: 1 as const, capturedAt: start.toISOString(), extensionId: owners[0]! };
    expect(await f.recovery.restore("p", target)).toEqual({ extensions: [], records: 0 });
    await storage.verify(a!, asset);
    await expect(storage.verify(b!, asset)).rejects.toThrow();
    await f.recovery.restore("p", { ...target, extensionId: owners[1]! });
    await storage.verify(b!, asset);
  } finally {
    await f.close();
  }
});
