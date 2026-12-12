import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteSessionsAppService,
  createSqliteWorkspaceSessionsAppService,
  createSqliteWorkspacesAppService,
  type HistorySourceOwner,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { historyItemId, historyOwnerKey } from "./identity";

const alice: HistorySourceOwner = { managerOrigin: "https://manager.example", accountId: "alice" };
const bob: HistorySourceOwner = { ...alice, accountId: "bob" };
const fixture = (initial?: HistorySourceOwner) => {
  const home = mkdtempSync(join(tmpdir(), "history-relations-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  let local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  let active = initial ? { owner: initial, controller: new AbortController() } : undefined;
  const open = () =>
    createAppRecordsServices({
      home,
      storageRoot: join(home, "storage"),
      deviceId: "device-a",
      local,
      privateOwner: async () => active && { owner: active.owner, signal: active.controller.signal },
    });
  let manager = open();
  const services = () => {
    const cleanup = {
      onCleanupError: (error: unknown) => {
        throw error;
      },
      onRepaired: () => {},
    };
    return {
      sessions: createSqliteSessionsAppService(connection.db, manager.core.links, cleanup),
      workspaces: createSqliteWorkspacesAppService(connection.db, manager.core.links, cleanup),
      memberships: createSqliteWorkspaceSessionsAppService(connection.db, manager.core.links),
    };
  };
  return {
    home,
    services,
    get local() {
      return local;
    },
    get core() {
      return manager.core;
    },
    get records() {
      return manager.records;
    },
    setOwner(owner?: HistorySourceOwner) {
      active?.controller.abort(new Error("Sign-in changed"));
      active = owner ? { owner, controller: new AbortController() } : undefined;
    },
    async restart() {
      await manager.records.close();
      connection.close();
      connection = openSqliteDatabase({ home, experimental: true });
      local = createSqliteCoreServices(connection.db);
      manager = open();
    },
    async close() {
      try {
        await manager.records.close();
      } finally {
        connection.close();
        rmSync(home, { recursive: true, force: true });
      }
    },
  };
};

test("signed-out workspace moves retain previous context after restart", async () => {
  const f = fixture();
  try {
    const app = f.services();
    for (const [id, name] of [
      ["a", "First"],
      ["b", "Second"],
      ["c", "Current"],
    ])
      await app.workspaces.createStandalone({ id, name, project_id: "p" });
    await app.sessions.create({ id: "s", project_id: "p", title: "Session", agent: "test", status: "completed" });
    for (const id of ["a", "b", "c"]) await app.memberships.link(id, "s");
    expect(f.local.sessions.get("s")?.workspace_id).toBe("c");
    expect((await f.core.links.readAnchors("session", "p", "s")).map(({ id }) => id).sort()).toEqual(["a", "b"]);
    expect(f.local.history.owner("session", "s")).toBeNull();
    await f.restart();
    expect((await f.services().sessions.get("s"))?.anchors_json.map(({ id }) => id).sort()).toEqual(["a", "b"]);
    expect(
      (
        await f.core.links.relatedLocalIds(
          "session",
          "p",
          { type: "workspace", id: "a", extensionId: "pstdio" },
          { limit: 1 },
        )
      ).ids,
    ).toEqual(["s"]);
    const local = f.records.forOwner({ projectId: "p", ownerId: "core", space: { type: "local-unclaimed" } });
    const item = await local.get(historyItemId("session", "device-a", "s"));
    expect(item?.value.projectId).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("first authenticated reconciliation adopts live history and keeps deleted unclaimed retirement evidence", async () => {
  const f = fixture();
  try {
    const app = f.services();
    for (const id of ["live", "gone"]) await app.workspaces.createStandalone({ id, name: id, project_id: "p" });
    await app.workspaces.softDelete("gone");
    f.setOwner(alice);
    await f.core.history.reconcile("p");
    expect(f.local.history.owner("workspace", "live")).toEqual({ projectId: "p", owner: alice });
    expect(f.local.history.owner("workspace", "gone")).toBeNull();
    expect(f.local.history.change("workspace", "gone")?.deleted).toBe(true);
    expect(
      f.local.history.capture("workspace", "gone", f.local.history.change("workspace", "gone")!.revision, alice),
    ).toBeNull();
    const local = f.records.forOwner({ projectId: "p", ownerId: "core", space: { type: "local-unclaimed" } });
    expect(await local.get(historyItemId("workspace", "device-a", "live"))).toBeUndefined();
    const claimed = f.records.forOwner({
      projectId: "p",
      ownerId: "core",
      space: { type: "private", userId: historyOwnerKey(alice) },
    });
    expect((await claimed.get(historyItemId("workspace", "device-a", "live")))?.value.localSource).toMatchObject({
      entityId: "live",
      deviceId: "device-a",
    });
  } finally {
    await f.close();
  }
});

test("a failed preinsert retains the first claim for retry after account change", async () => {
  const f = fixture(alice);
  try {
    const input = { id: "retry", name: "Retry", project_id: "p" };
    await expect(
      f.services().workspaces.createStandalone(input, async () => {
        throw new Error("Insert preparation stopped");
      }),
    ).rejects.toThrow("Insert preparation stopped");
    expect(f.local.workspaces.get("retry")).toBeNull();
    f.setOwner(bob);
    await f.restart();
    await f.services().workspaces.createStandalone(input);
    expect(f.local.history.owner("workspace", "retry")).toEqual({ projectId: "p", owner: alice });
  } finally {
    await f.close();
  }
});

test("history repair removes references to a canonical tombstone whose descriptor is absent after restart", async () => {
  const f = fixture(alice);
  try {
    const app = f.services();
    await app.workspaces.createStandalone({ id: "target", name: "Target", project_id: "p" });
    await app.sessions.create({ id: "s", project_id: "p", title: "Session", agent: "test", status: "completed" });
    await app.sessions.addAnchors("s", [{ type: "workspace", extensionId: "pstdio", id: "target", role: "context" }]);
    const privateRecords = f.records.forOwner({
      projectId: "p",
      ownerId: "core",
      space: { type: "private", userId: historyOwnerKey(alice) },
    });
    await privateRecords.commit({
      operationId: "remote-target-removal",
      edits: [{ id: historyItemId("workspace", "device-a", "target"), kind: "history-workspace", delete: true }],
    });
    await f.restart();
    await f.core.history.reconcile("p");
    expect(await f.core.links.readAnchors("session", "p", "s")).toEqual([]);
  } finally {
    await f.close();
  }
});

test("remote history reads keep the query account and distinct target device identities", async () => {
  const f = fixture(bob);
  try {
    await f
      .services()
      .sessions.create({ id: "s", project_id: "p", title: "Local Bob", agent: "test", status: "completed" });
    const links = Object.fromEntries(
      ["remote-one", "remote-two"].map((deviceId) => {
        const ref = coreItemReference("core", "history-workspace", historyItemId("workspace", deviceId, "w"));
        return [
          `context:${ref.target}`,
          {
            ...ref.details,
            targetDeviceId: deviceId,
            target: {
              type: "workspace",
              extensionId: "pstdio",
              projectId: "p",
              id: "w",
              device: { ownerId: alice.accountId, id: deviceId, name: deviceId },
            },
          },
        ];
      }),
    );
    await f.records
      .forOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId: historyOwnerKey(alice) } })
      .commit({
        operationId: "remote-session",
        edits: [
          {
            id: historyItemId("session", "remote-source", "s"),
            kind: "history-session",
            set: { "/localSource": { kind: "session", entityId: "s", deviceId: "remote-source" }, "/links": links },
          },
        ],
      });
    const anchors = await f.core.history.readHistoryAnchors({
      projectId: "p",
      kind: "session",
      entityId: "s",
      deviceId: "remote-source",
      owner: alice,
    });
    expect(anchors.map(({ device }) => device?.id).sort()).toEqual(["remote-one", "remote-two"]);
    expect(f.local.history.owner("session", "s")?.owner).toEqual(bob);
  } finally {
    await f.close();
  }
});

test("zero-anchor sources keep their initial account through sign-out, restart and later context edits", async () => {
  const f = fixture(alice);
  try {
    let app = f.services();
    await app.workspaces.createStandalone({ id: "a", name: "First", project_id: "p" });
    await app.workspaces.createStandalone({ id: "b", name: "Current", project_id: "p" });
    await app.sessions.create({ id: "s", project_id: "p", title: "Session", agent: "test", status: "completed" });
    for (const [kind, id] of [
      ["session", "s"],
      ["workspace", "a"],
      ["workspace", "b"],
    ] as const)
      expect(f.local.history.owner(kind, id)).toEqual({ projectId: "p", owner: alice });
    await app.memberships.link("a", "s");
    f.setOwner();
    await app.sessions.update("s", { title: "Changed while signed out" });
    f.setOwner(bob);
    await f.restart();
    app = f.services();
    await app.memberships.link("b", "s");
    expect(f.local.history.owner("session", "s")).toEqual({ projectId: "p", owner: alice });
    expect((await app.sessions.get("s"))?.title).toBe("Changed while signed out");
    expect((await f.core.links.readAnchors("session", "p", "s")).map(({ id }) => id)).toEqual(["a"]);
    await app.sessions.create({ id: "new", project_id: "p", title: "New", agent: "test", status: "completed" });
    expect(f.local.history.owner("session", "new")).toEqual({ projectId: "p", owner: bob });
  } finally {
    await f.close();
  }
});
