import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { openStore } from "pstdio-records";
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
