import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { historyItemId, historyOwnerKey } from "./identity";

// Both directions exercise the real indexed repair path; tombstones have no source descriptor.
test("private changes repair only their history neighbourhood, including new edges to terminal targets", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-changed-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const alice = { managerOrigin: "https://manager.example", accountId: "alice" };
  const bob = { ...alice, accountId: "bob" };
  const manager = createAppRecordsServices({ home, storageRoot: join(home, "storage"), local, deviceId: "home" });
  const records = manager.records.forOwner({
    projectId: "p",
    ownerId: "core",
    space: { type: "private", userId: historyOwnerKey(alice) },
  });
  const item = (kind: "session" | "workspace", id: string, deviceId = "home") => historyItemId(kind, deviceId, id);
  const edge = (id: string, deviceId = "home") => {
    const ref = coreItemReference("core", "history-workspace", item("workspace", id, deviceId));
    return [
      `context:${ref.target}`,
      { ...ref.details, targetDeviceId: deviceId, target: { type: "workspace", extensionId: "pstdio", id } },
    ] as const;
  };
  const source = (id: string, target: string, deviceId = "home") => ({
    id: item("session", id, deviceId),
    kind: "history-session",
    set: {
      "/localSource": { kind: "session", entityId: id, deviceId },
      "/links": Object.fromEntries([edge(target), edge("weak")]),
    },
  });
  try {
    local.sessions.create({ id: "s", project_id: "p", title: "Session" });
    local.sessions.create({ id: "other", project_id: "p", title: "Another account's retained source" });
    local.history.claim("session", "s", "p", alice);
    local.history.claim("session", "other", "p", bob);
    local.history.claim("workspace", "terminal", "p", alice);
    await records.commit({
      operationId: "initial-edges",
      edits: [source("s", "terminal"), source("other", "terminal"), source("unrelated", "still-live", "remote")],
    });
    await records.commit({
      operationId: "terminal",
      edits: [{ id: item("workspace", "terminal"), kind: "history-workspace", delete: true }],
    });
    const repairChanged = manager.core.history.repairChanged;
    await repairChanged("p", alice, [`core:${item("workspace", "terminal")}`]);
    expect(Object.keys((await records.get(item("session", "s")))!.value.links as object)).toEqual([edge("weak")[0]]);
    expect(Object.keys((await records.get(item("session", "other")))!.value.links as object)).toContain(
      edge("terminal")[0],
    );
    expect(Object.keys((await records.get(item("session", "unrelated", "remote")))!.value.links as object)).toContain(
      edge("still-live")[0],
    );
    expect(local.history.owner("session", "other")!.owner).toEqual(bob);
    expect(local.history.owner("workspace", "weak")).toBeNull();
    // A changed source, rather than a changed target, must also discover a late stale edge.
    await records.commit({ operationId: "late-edge", edits: [source("s", "terminal")] });
    await repairChanged("p", alice, [`core:${item("session", "s")}`, "pstdio.planner:unrelated"]);
    expect(Object.keys((await records.get(item("session", "s")))!.value.links as object)).toEqual([edge("weak")[0]]);
    // Device identity precedes local claim lookup, even when IDs collide on this device.
    const foreign = edge("terminal", "remote");
    await records.commit({
      operationId: "foreign-weak",
      edits: [{ id: item("session", "s"), kind: "history-session", set: { "/links": Object.fromEntries([foreign]) } }],
    });
    await repairChanged("p", alice, [`core:${item("session", "s")}`]);
    expect(Object.keys((await records.get(item("session", "s")))!.value.links as object)).toEqual([foreign[0]]);
    expect(local.history.owner("workspace", "terminal")!.owner).toEqual(alice);
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
