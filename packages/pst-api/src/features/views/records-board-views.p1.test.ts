import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewPurpose, savedViewsKind } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../../services/records/service";
import { parseRecordViewAddress } from "./record-view-address";
import { createRecordsBoardViewsService, type RecordsBoard } from "./records-board-views";
import { createBoardViewsRoutes } from "./routes";

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "records-board-api-"));
  const database = openSqliteDatabase({ home: join(root, "home"), experimental: true });
  const local = createSqliteCoreServices(database.db);
  const projectId = local.projects.create({ name: "Boards" }).id;
  const app = createAppRecordsServices({
    home: database.home,
    storageRoot: join(root, "storage"),
    deviceId: "board-device",
    local,
  });
  const enabledOwners = ["owner.one", "owner.two"];
  const boards: RecordsBoard[] = enabledOwners.map((extensionId) => ({
    id: `${extensionId}.view.tasks`,
    extensionId,
    storageKind: "saved-view",
    title: extensionId,
    kind: "dataTable",
    initialViews: [
      {
        id: "all",
        title: "All",
        settings: { ...DEFAULT_DATA_TABLE_SETTINGS },
        filter: EMPTY_VIEW_FILTER,
        sorts: [],
      },
    ],
    fields: async () => [],
  }));
  for (const ownerId of enabledOwners)
    await app.records.registerKinds({ projectId, ownerId, kinds: { "saved-view": savedViewsKind } });
  const service = createRecordsBoardViewsService({
    records: app.records,
    catalog: async () => ({ boards, enabledOwners }),
  });
  const routes = new OpenAPIHono().route("/v1", createBoardViewsRoutes({ boardViewsApi: service }));
  return {
    projectId,
    service,
    routes,
    records: app.records,
    boards,
    enabledOwners,
    async close() {
      await app.records.close();
      database.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};

test("native saved-view HTTP routes preserve validation and last-view status codes on Records", async () => {
  const f = await fixture();
  try {
    const boardId = f.boards[0]!.id;
    const prefix = `/v1/projects/${f.projectId}`;
    const current = await (await f.routes.request(`${prefix}/boards/${boardId}/views/query`)).json();
    const id = current.items[0].id;
    expect((await f.routes.request(`${prefix}/board-views/${id}`, { method: "DELETE" })).status).toBe(409);
    const invalid = await f.routes.request(`${prefix}/board-views/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ settings: { viewMode: "board" } }),
    });
    expect(invalid.status).toBe(400);
    const created = await f.routes.request(`${prefix}/boards/${boardId}/views`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title: "HTTP view" }),
    });
    expect(created.status).toBe(201);
    const view = await created.json();
    expect((await (await f.routes.request(`${prefix}/board-views/${view.id}`)).json()).title).toBe("HTTP view");
    f.enabledOwners.splice(0, 1);
    expect((await f.routes.request(`${prefix}/board-views/${view.id}`)).status).toBe(404);
  } finally {
    await f.close();
  }
});

test("field cleanup preserves a concurrent rename and ignores unavailable field metadata", async () => {
  const f = await fixture();
  try {
    const board = f.boards[0]!;
    const view = await f.service.create(f.projectId, board.id, {
      title: "Before",
      settings: { hiddenColumns: ["gone"] },
    });
    board.clean = async () => undefined;
    expect((await f.service.get(f.projectId, view.id)).settings).toMatchObject({ hiddenColumns: ["gone"] });
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    board.clean = async (value) => {
      entered.resolve();
      await resume.promise;
      return {
        title: value.title,
        settings: { ...value.settings, hiddenColumns: [] },
        filter: value.filter,
        sorts: value.sorts,
      };
    };
    const reading = f.service.get(f.projectId, view.id);
    await entered.promise;
    await f.service.update(f.projectId, view.id, { title: "Concurrent rename" });
    resume.resolve();
    expect(await reading).toMatchObject({ title: "Concurrent rename", settings: { hiddenColumns: [] } });
  } finally {
    await f.close();
  }
});

test("cleanup uses the observation captured with its value when another edit lands during lookup", async () => {
  const f = await fixture();
  try {
    const board = f.boards[0]!;
    const view = await f.service.create(f.projectId, board.id, {
      title: "Race",
      settings: { hiddenColumns: ["gone"] },
    });
    const localId = parseRecordViewAddress(f.projectId, view.id).id;
    board.clean = async (value) => ({
      title: value.title,
      filter: value.filter,
      sorts: value.sorts,
      settings: {
        ...value.settings,
        hiddenColumns:
          "hiddenColumns" in value.settings ? value.settings.hiddenColumns.filter((id) => id !== "gone") : [],
      },
    });
    let updated = false;
    const racing = createRecordsBoardViewsService({
      catalog: async () => ({ boards: f.boards, enabledOwners: f.enabledOwners }),
      records: {
        ...f.records,
        forOwner: (owner) => {
          const actual = f.records.forOwner(owner);
          return {
            ...actual,
            get: async (id) => {
              const row = await actual.get(id);
              if (owner.ownerId === board.extensionId && id === localId && !updated) {
                updated = true;
                await actual.commit({
                  operationId: actual.ids.create(),
                  edits: [
                    {
                      id,
                      kind: board.storageKind,
                      set: { "/settings/hiddenColumns": ["keep"] },
                    },
                  ],
                });
              }
              return row;
            },
          };
        },
      },
    });
    expect((await racing.get(f.projectId, view.id)).settings).toMatchObject({ hiddenColumns: ["keep"] });
    const stored = await f.records.forOwner({ projectId: f.projectId, ownerId: board.extensionId }).get(localId);
    expect(stored?.value.settings).toMatchObject({ hiddenColumns: ["keep"] });
  } finally {
    await f.close();
  }
});

test("native board API resolves extension ownership and preserves orphan cleanup", async () => {
  const f = await fixture();
  try {
    const [one, two] = f.boards;
    const first = (await f.service.list(f.projectId, one!.id)).views[0]!;
    const other = (await f.service.list(f.projectId, two!.id)).views[0]!;
    expect(first.id).not.toBe(other.id);
    expect((await f.service.get(f.projectId, first.id)).boardId).toBe(one!.id);
    const created = await f.service.create(f.projectId, one!.id, { title: "Mine" });
    await f.service.setDefault(f.projectId, one!.id, created.id);
    expect((await f.service.list(f.projectId, one!.id)).defaultViewId).toBe(created.id);
    f.boards.splice(0, 1);
    await expect(f.service.get(f.projectId, created.id)).rejects.toMatchObject({ status: 404 });
    const orphaned = await f.service.orphaned(f.projectId);
    expect(orphaned.map((view) => view.id).sort()).toEqual([first.id, created.id].sort());
    await f.service.remove(f.projectId, first.id);
    await f.service.remove(f.projectId, created.id);
    expect(await f.service.orphaned(f.projectId)).toEqual([]);
    f.boards.push(one!);
    expect((await f.service.list(f.projectId, one!.id)).views).toHaveLength(1);
    expect((await f.service.list(f.projectId, two!.id)).views.map((view) => view.id)).toEqual([other.id]);
    const restoredId = (await f.service.list(f.projectId, one!.id)).views[0]!.id;
    f.enabledOwners.splice(0, 1);
    await expect(f.service.get(f.projectId, restoredId)).rejects.toMatchObject({ status: 404 });
  } finally {
    await f.close();
  }
});

test("native identities distinguish equal owner-local record IDs", async () => {
  const f = await fixture();
  try {
    for (const board of f.boards) {
      const records = f.records.forOwner({ projectId: f.projectId, ownerId: board.extensionId });
      await records.commit({
        operationId: records.ids.create(),
        edits: [
          {
            id: "same-local-id",
            kind: board.storageKind,
            replace: {
              purpose: savedViewPurpose,
              type: "view",
              boardId: board.id,
              title: board.title,
              settings: { ...DEFAULT_DATA_TABLE_SETTINGS },
              filter: EMPTY_VIEW_FILTER,
              sorts: [],
              position: records.positions.between(null, null),
            },
          },
        ],
      });
    }
    const first = (await f.service.list(f.projectId, f.boards[0]!.id)).views.find(
      (view) => view.title === f.boards[0]!.title,
    )!;
    const second = (await f.service.list(f.projectId, f.boards[1]!.id)).views.find(
      (view) => view.title === f.boards[1]!.title,
    )!;
    expect(first.id).not.toBe(second.id);
    expect((await f.service.get(f.projectId, first.id)).title).toBe(f.boards[0]!.title);
    await f.service.update(f.projectId, second.id, { title: "Only second" });
    expect((await f.service.get(f.projectId, first.id)).title).toBe(f.boards[0]!.title);
    expect((await f.service.get(f.projectId, second.id)).title).toBe("Only second");
    await expect(f.service.get("another-project", first.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      f.service.create(f.projectId, f.boards[0]!.id, { title: "Wrong source", copyFrom: second.id }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(f.service.setDefault(f.projectId, f.boards[0]!.id, second.id)).rejects.toMatchObject({ status: 400 });
  } finally {
    await f.close();
  }
});

test("orphan pages bound reads and retain a cursor through pages of active views", async () => {
  const f = await fixture();
  try {
    const one = f.boards[0]!;
    const orphan = await f.service.create(f.projectId, one.id, { title: "Removed board" });
    await f.service.list(f.projectId, f.boards[1]!.id);
    f.boards.splice(0, 1);
    const ids: string[] = [];
    let cursor: string | undefined;
    let requests = 0;
    do {
      const page = await f.service.queryOrphaned(f.projectId, { limit: 1, cursor });
      expect(page.items.length).toBeLessThanOrEqual(1);
      ids.push(...page.items.map((view) => view.id));
      cursor = page.nextCursor ?? undefined;
      expect(++requests).toBeLessThan(10);
    } while (cursor);
    expect(ids).toContain(orphan.id);
    expect(new Set(ids).size).toBe(ids.length);
  } finally {
    await f.close();
  }
});

test("orphan pages share a bounded limit across owners and resume inside the next owner", async () => {
  const f = await fixture();
  try {
    const [active, removed] = f.boards;
    await f.service.create(f.projectId, removed!.id, { title: "Another view" });
    const orphans = (await f.service.list(f.projectId, removed!.id)).views;
    expect(orphans).toHaveLength(2);
    f.boards.splice(1, 1);
    const emptyFirstOwner = await f.service.queryOrphaned(f.projectId, { limit: 2 });
    expect(emptyFirstOwner.items).toHaveLength(1);
    await f.service.list(f.projectId, active!.id);
    const first = await f.service.queryOrphaned(f.projectId, { limit: 2 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeString();
    const last = await f.service.queryOrphaned(f.projectId, { limit: 2, cursor: first.nextCursor! });
    expect([...first.items, ...last.items].map((row) => row.id).sort()).toEqual(orphans.map((row) => row.id).sort());
    expect(last.nextCursor).toBeNull();
    f.enabledOwners.splice(1, 1);
    await expect(f.service.queryOrphaned(f.projectId, { cursor: first.nextCursor! })).rejects.toThrow(
      "another catalog",
    );
    expect((await f.service.queryOrphaned(f.projectId)).items).toEqual([]);
  } finally {
    await f.close();
  }
});
