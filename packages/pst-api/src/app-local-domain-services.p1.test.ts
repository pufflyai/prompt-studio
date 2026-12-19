import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppLocalDomainServices } from "./app-local-domain-services";
import { EventBus } from "./features/sync/event-bus";
import { createRecordsBoardSync } from "./features/views/records-board-sync";
import { createProjectWork } from "./services/project-work";
import { createSqliteSyncService } from "./services/sqlite-sync-service";
import { createSqliteAppRecordsState } from "./sqlite-app-records-state";

test("local domain services use actual SQLite and Records ports for workspaces, links, bytes and sync", async () => {
  const home = mkdtempSync(join(tmpdir(), "local-domain-services-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const eventBus = new EventBus();
  const storageRoot = join(home, "storage");
  const state = createSqliteAppRecordsState({
    db: connection.db,
    home,
    storageRoot,
    deviceId: "device",
    eventBus,
    identity: () => undefined,
    runtime: () => undefined,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  state.local.projects.create({ id: "p", name: "Project" });
  const boards = createRecordsBoardSync({
    records: state.manager.records,
    eventBus,
    projectIds: state.app.syncState.projectIds,
  });
  const events: string[] = [];
  const work = createProjectWork();
  try {
    const domain = createAppLocalDomainServices({
      dbs: state.app,
      syncService: createSqliteSyncService({ local: state.app.syncState, boards }),
      eventBus,
      storageRoot,
      projectWork: work,
      workspaceHooks: {
        onCreated: (workspace) => {
          events.push(`created:${workspace.id}`);
        },
        onDeleted: (workspace) => {
          events.push(`deleted:${workspace.id}`);
        },
      },
    });
    expect(domain.projectService.work).toBe(work);
    expect((await domain.projectService.get("p"))?.name).toBe("Project");
    const workspace = await domain.workspaceService.createStandalone({ project_id: "p", name: "Workspace" });
    const session = await state.app.sessionsDBService.create({
      project_id: "p",
      title: "Session",
      agent: "test",
      status: "completed",
    });
    const link = await domain.workspaceSessionService.link(workspace.id, session.id);
    expect((await domain.workspaceSessionService.getWorkspaceBySessionId(session.id))?.id).toBe(workspace.id);
    const file = await domain.fileService.upload({
      project_id: "p",
      file_name: "Attached.txt",
      file_kind: "attachment",
      data: Buffer.from("Owned bytes"),
    });
    expect(await Bun.file(file.storage_path).text()).toBe("Owned bytes");
    const snapshot = await domain.syncService.getFullState();
    expect(snapshot.workspace_sessions).toEqual([link]);
    expect(snapshot.sessions).toContainEqual(expect.objectContaining({ id: session.id }));
    expect(snapshot.files).toContainEqual(expect.objectContaining({ id: file.id }));
    expect(events).toEqual([`created:${workspace.id}`]);
    await domain.workspaceService.softDelete(workspace.id);
    expect(events).toEqual([`created:${workspace.id}`, `deleted:${workspace.id}`]);
    expect(state.local.history.change("workspace", workspace.id)?.deleted).toBe(true);
    const sequence = eventBus.seq;
    const notifications = domain.notificationService;
    const notification = await notifications.create({
      projectId: "p",
      title: "Review workspace",
      kind: "needs_review",
      dedupeKey: "workspace-review",
    });
    expect(notification).toMatchObject({ title: "Review workspace", status: "open", source: "api" });
    expect(await notifications.count("p")).toEqual({ count: 1 });
    expect((await notifications.list("p")).items).toEqual([notification]);
    expect(await notifications.setStatus("p", notification.id, { status: "read" })).toMatchObject({ status: "read" });
    const readSequence = eventBus.seq;
    await notifications.setStatus("p", notification.id, { status: "read" });
    expect(eventBus.seq).toBe(readSequence);
    expect(await notifications.setStatus("another-project", notification.id, { status: "done" })).toBeNull();
    await notifications.snooze("p", notification.id, "2000-01-01T00:00:00.000Z");
    expect(await notifications.wakeDueSnoozed()).toEqual([
      expect.objectContaining({ id: notification.id, status: "open" }),
    ]);
    expect(await notifications.resolveByDedupeKey("p", "workspace-review")).toMatchObject({
      resolved: 1,
      notifications: [expect.objectContaining({ id: notification.id, status: "done" })],
    });
    expect(await notifications.get("p", notification.id)).toMatchObject({ status: "done" });
    expect(eventBus.getSince(sequence).map(({ table }) => table)).toEqual(Array(5).fill("notifications"));
  } finally {
    await boards.close();
    await state.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
