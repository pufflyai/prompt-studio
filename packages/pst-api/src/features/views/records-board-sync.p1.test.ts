import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewPurpose, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
import type { RecordEdit } from "pst-api-contracts/extension-kernel";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../../services/records/service";
import type { RecordsOwner } from "../../services/records/types";
import { EventBus, type SyncEvent } from "../sync/event-bus";
import { recordViewAddress } from "./record-view-address";
import { createRecordsBoardSync } from "./records-board-sync";

const eventDuring = async <T>(bus: EventBus, match: (event: SyncEvent) => boolean, action: () => Promise<T>) => {
  const found = Promise.withResolvers<SyncEvent>();
  const stop = bus.subscribe((event) => {
    if (match(event)) found.resolve(event);
  });
  const timer = setTimeout(() => found.reject(new Error("Saved-view event was not delivered")), 10_000);
  try {
    return (await Promise.all([action(), found.promise]))[0];
  } finally {
    clearTimeout(timer);
    stop();
  }
};

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "records-board-sync-"));
  const database = openSqliteDatabase({ home: join(root, "home"), experimental: true });
  const local = createSqliteCoreServices(database.db);
  const projects = [local.projects.create({ name: "One" }).id, local.projects.create({ name: "Two" }).id];
  const app = createAppRecordsServices({
    home: database.home,
    storageRoot: join(root, "storage"),
    deviceId: "sync-device",
    local,
  });
  const bus = new EventBus();
  const sync = createRecordsBoardSync({ records: app.records, eventBus: bus, projectIds: async () => projects });
  const api = async (owner: RecordsOwner, kind = "saved-view") => {
    await app.records.registerKinds({ ...owner, kinds: { [kind]: savedViewsKind } });
    const records = app.records.forOwner(owner);
    return views(records, {
      kind,
      resolve: () => ({
        id: `${owner.ownerId}.view.tasks`,
        initialViews: [
          {
            id: "all",
            title: "All",
            settings: DEFAULT_DATA_TABLE_SETTINGS,
            filter: EMPTY_VIEW_FILTER,
            sorts: [],
          },
        ],
      }),
    });
  };
  return {
    projects,
    api,
    bus,
    sync,
    records: app.records,
    async close() {
      await sync.close();
      await app.records.close();
      database.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};
const board = { kind: "view" as const, id: "tasks" };

test("extension Records edits reach native saved-view snapshots and events", async () => {
  const f = await fixture();
  try {
    expect(await f.sync.snapshot()).toEqual({ board_views: [], board_default_views: [] });
    const projectId = f.projects[0]!;
    const ownerId = "test.boards";
    const api = await f.api({ projectId, ownerId });
    const first = (await api.list(board)).views[0]!;
    const created = await eventDuring(
      f.bus,
      (event) =>
        event.table === "board_views" &&
        event.op === "set" &&
        (event.data as { title?: string }).title === "Created by extension",
      () => api.create(board, { title: "Created by extension" }),
    );
    const owner = { extensionId: ownerId, storageKind: "saved-view" };
    const createdId = recordViewAddress(projectId, owner, created.id);
    await eventDuring(
      f.bus,
      (event) =>
        event.table === "board_default_views" &&
        (event.data as { default_view_id?: string }).default_view_id === createdId,
      () => api.setDefault(board, created.id),
    );
    await api.reorder(board, [created.id, first.id]);
    const snapshot = await f.sync.snapshot();
    expect(snapshot.board_views.map((row) => [row.id, row.sort_order])).toEqual([
      [createdId, 0],
      [recordViewAddress(projectId, owner, first.id), 1],
    ]);
    expect(snapshot.board_default_views).toEqual([
      expect.objectContaining({
        project_id: projectId,
        extension_instance_id: ownerId,
        board_id: "tasks",
        storage_kind: "saved-view",
        default_view_id: createdId,
      }),
    ]);
    await eventDuring(
      f.bus,
      (event) =>
        event.table === "board_views" && event.op === "delete" && (event.data as { id?: string }).id === createdId,
      () => api.remove(board, created.id),
    );
    expect((await f.sync.snapshot()).board_views.map((row) => row.id)).toEqual([
      recordViewAddress(projectId, owner, first.id),
    ]);
  } finally {
    await f.close();
  }
});

test("snapshot identities include project and kind, private rows stay private, and close releases observers", async () => {
  const f = await fixture();
  try {
    const ownerId = "test.boards";
    const firstApi = await f.api({ projectId: f.projects[0]!, ownerId });
    const secondApi = await f.api({ projectId: f.projects[1]!, ownerId });
    const first = (await firstApi.list(board)).views[0]!;
    const second = (await secondApi.list(board)).views[0]!;
    expect(first.id).toBe(second.id);
    const otherKind = await f.api({ projectId: f.projects[0]!, ownerId }, "next-view");
    await otherKind.list(board);
    const personal = await f.api({
      projectId: f.projects[0]!,
      ownerId,
      space: { type: "private", userId: JSON.stringify(["https://manager.example", "alice"]) },
    });
    const secret = (await personal.list(board)).views[0]!;
    await personal.update(board, secret.id, { title: "PRIVATE" });
    const snapshot = await f.sync.snapshot();
    expect(snapshot.board_views).toHaveLength(3);
    expect(new Set(snapshot.board_views.map((row) => row.id)).size).toBe(3);
    expect(new Set(snapshot.board_default_views.map((row) => row.id)).size).toBe(3);
    expect(snapshot.board_views.some((row) => row.title === "PRIVATE")).toBeFalse();
    const [target] = f.projects;
    const projectRows = await f.sync.snapshot(target!);
    expect(projectRows.board_views).toEqual(snapshot.board_views.filter((row) => row.project_id === target));
    expect(projectRows.board_default_views).toEqual(
      snapshot.board_default_views.filter((row) => row.project_id === target),
    );
    expect(await f.sync.snapshot()).toEqual(snapshot);
    await f.sync.close();
    const before = f.bus.seq;
    await firstApi.update(board, first.id, { title: "After close" });
    expect(f.bus.seq).toBe(before);
  } finally {
    await f.close();
  }
});

test("snapshot pages a saved-view kind beyond one window and removes its deleted project's rows", async () => {
  const f = await fixture();
  try {
    const projectId = f.projects[0]!;
    const ownerId = "test.boards";
    const api = await f.api({ projectId, ownerId });
    const first = (await api.list(board)).views[0]!;
    const records = f.records.forOwner({ projectId, ownerId });
    let position = String((await records.get(first.id))!.value.position);
    const edits: RecordEdit[] = Array.from({ length: 201 }, (_, index) => {
      position = records.positions.between(position, null);
      return {
        id: `page-${index}`,
        kind: "saved-view",
        replace: {
          purpose: savedViewPurpose,
          type: "view",
          boardId: `${ownerId}.view.tasks`,
          title: `View ${index}`,
          settings: { ...DEFAULT_DATA_TABLE_SETTINGS },
          filter: EMPTY_VIEW_FILTER,
          sorts: [],
          position,
        },
      };
    });
    for (let offset = 0; offset < edits.length; offset += 100)
      await records.commit({ operationId: records.ids.create(), edits: edits.slice(offset, offset + 100) });
    const snapshot = await f.sync.snapshot();
    expect(snapshot.board_views).toHaveLength(202);
    expect(snapshot.board_views.at(-1)).toMatchObject({ title: "View 200", sort_order: 201 });
    const deletes: string[] = [];
    const stop = f.bus.subscribe((event) => {
      if (event.table === "board_views" && event.op === "delete") deletes.push((event.data as { id: string }).id);
    });
    await eventDuring(
      f.bus,
      (event) => event.table === "board_views" && event.op === "delete",
      async () => {
        // The app's committed project cascade publishes child rows before the project event.
        for (const row of snapshot.board_views) f.bus.emit("board_views", "delete", row);
        for (const row of snapshot.board_default_views) f.bus.emit("board_default_views", "delete", row);
        f.projects.splice(0, 1);
        f.bus.emit("projects", "delete", { id: projectId });
      },
    );
    expect((await f.sync.snapshot()).board_views).toEqual([]);
    expect((await f.sync.snapshot()).board_default_views).toEqual([]);
    stop();
    expect(deletes).toHaveLength(202);
    expect(new Set(deletes).size).toBe(202);
  } finally {
    await f.close();
  }
});
