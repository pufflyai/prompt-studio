import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createResourceLinksDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";

test("local session links stay off the project stream and move to the first authenticated private history", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-device-links-"));
  try {
    const db = await createDb({ path: join(home, "pstdio.db") });
    const review = { type: "extension-upgrade-review", id: "review", projectId: "p", extensionId: "pstdio" };
    const project = { projectId: "p", extensionId: "pstdio", type: "project", id: "p" };
    const source = { projectId: "p", extensionId: "pstdio", id: "s", type: "session", label: "Session" };
    const workspace = {
      projectId: "p",
      extensionId: "pstdio",
      id: "w",
      type: "workspace",
      label: "Work",
      shorthand: "WS-1",
    };
    try {
      await db.pglite.exec(`INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now());
 INSERT INTO workspaces(id,name,project_id,workspace_shorthand,created_at,updated_at) VALUES ('w','Work','p','WS-1',now(),now());
 INSERT INTO sessions(id,title,project_id,created_at,updated_at) VALUES ('s','Session','p',now(),now())`);
      const links = createResourceLinksDBService(db.db);
      await links.add(source, [{ ...workspace, role: "source" }]);
      await links.add(workspace, [{ ...project, label: "Original", metadata: { section: "intro" } }, review]);
      await links.add(project, [workspace]);
    } finally {
      await db.close();
    }
    const input = { home, deviceId: "device", projects: [], release: "0.53.0", startedAt: 110 };
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    const staged = join(home, "upgrade/staged");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const local = createSqliteCoreServices(connection.db);
    const owner = { managerOrigin: "https://manager.example/one", accountId: "account" };
    let signedIn = false;
    const app = createAppRecordsServices({
      home: staged,
      storageRoot: join(home, "storage"),
      deviceId: "device",
      local,
      privateOwner: async () => (signedIn ? { owner, signal: new AbortController().signal } : undefined),
    });
    try {
      const id = historyItemId("session", "device", "s");
      const core = { ownerId: "core", projectId: "p" };
      expect(await app.records.forOwner(core).get(id)).toBeUndefined();
      expect(await app.core.links.readAnchors("session", "p", "s")).toMatchObject([{ ...workspace, role: "source" }]);
      expect((await app.core.links.relatedLocalIds("session", "p", workspace, { limit: 1 })).ids).toEqual(["s"]);
      expect(local.history.owner("session", "s")).toBeNull();
      expect((await app.core.resourceEdges.list({ resource: project, direction: "both" })).items).toHaveLength(2);
      const device = app.records.forOwner({ ...core, space: { type: "local-unclaimed" } });
      expect((await device.get(id))?.value.localSource).toMatchObject({
        kind: "session",
        deviceId: "device",
        entityId: "s",
      });
      signedIn = true;
      await app.core.history.reconcile("p");
      expect(local.history.owner("session", "s")).toEqual({ projectId: "p", owner });
      expect(await device.get(id)).toBeUndefined();
      expect((await app.core.links.relatedLocalIds("workspace", "p", review, { limit: 1 })).ids).toEqual(["w"]);
      expect(
        (await app.core.links.relatedLocalIds("workspace", "p", { ...review, id: "other" }, { limit: 1 })).ids,
      ).toEqual([]);
      for (const direction of ["incoming", "outgoing"] as const) {
        expect((await app.core.links.relatedLocalIds("workspace", "p", project, { limit: 1, direction })).ids).toEqual([
          "w",
        ]);
      }
      expect(await app.core.links.readAnchors("workspace", "p", "w")).toContainEqual({
        ...project,
        label: "Original",
        metadata: { section: "intro" },
        role: "context",
      });
      const claimed = app.records.forOwner({ ...core, space: { type: "private", userId: historyOwnerKey(owner) } });
      expect((await claimed.get(id))?.value.links).toMatchObject({
        [`source:core:${historyItemId("workspace", "device", "w")}`]: { target: workspace, fromItem: true },
      });
      expect(await app.core.links.readAnchors("session", "p", "s")).toMatchObject([{ ...workspace, role: "source" }]);
      expect(await app.records.forOwner(core).get(id)).toBeUndefined();
    } finally {
      await app.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
