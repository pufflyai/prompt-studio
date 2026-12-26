import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as SDK from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
import type { Records, ViewRef } from "pst-api-contracts/extension-kernel";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../../services/records/service";

const board: ViewRef = { kind: "view", id: "tickets" };
const defaults = {
  id: board.id,
  initialViews: [
    {
      id: "table",
      title: "Table",
      settings: SDK.DEFAULT_DATA_TABLE_SETTINGS,
      filter: EMPTY_VIEW_FILTER,
      sorts: [],
    },
  ],
};

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "records-saved-views-"));
  const database = openSqliteDatabase({ home: join(root, "home"), experimental: true });
  const local = createSqliteCoreServices(database.db);
  const projectId = local.projects.create({ name: "Saved views" }).id;
  const owner = { projectId, ownerId: "saved-views-test" };
  const input = { home: database.home, storageRoot: join(root, "storage"), deviceId: crypto.randomUUID(), local };
  let app = await createAppRecordsServices(input);
  await app.records.registerKinds({
    ...owner,
    kinds: { view: SDK.savedViewsKind },
  });
  const records = () => app.records.forOwner(owner);
  const api = (bound: Records = records()) => SDK.views(bound, { kind: "view", resolve: () => defaults });
  return {
    api,
    records,
    registerKind: (kind: string) => app.records.registerKinds({ ...owner, kinds: { [kind]: SDK.savedViewsKind } }),
    async reopen() {
      await app.records.close();
      app = await createAppRecordsServices(input);
    },
    async close() {
      await app.records.close();
      database.close();
      await rm(root, { recursive: true, force: true });
    },
  };
};

test("saved view edits, order and default selection persist as the owner's records", async () => {
  const f = await fixture();
  try {
    const api = f.api();
    const initial = await api.list(board);
    expect(initial.views).toHaveLength(1);
    const first = initial.views[0]!;
    const second = await api.create(board, { title: "Second" });
    const third = await api.create(board, { title: "Third", copyFrom: second.id });
    await api.update(board, second.id, { title: "Renamed", settings: { hiddenColumns: ["title"] } });
    await api.reorder(board, [third.id, first.id, second.id]);
    await api.setDefault(board, second.id);
    await f.reopen();
    const persisted = await f.api().list(board);
    expect(persisted.views.map((view) => view.id)).toEqual([third.id, first.id, second.id]);
    expect(persisted.defaultViewId).toBe(second.id);
    expect(persisted.views[2]).toMatchObject({ title: "Renamed", settings: { hiddenColumns: ["title"] } });
    expect((await f.records().get(second.id))?.value.title).toBe("Renamed");
    await f.api().remove(board, first.id);
    await f.api().remove(board, third.id);
    await expect(f.api().remove(board, second.id)).rejects.toThrow("last saved view");
    await f.reopen();
    expect((await f.api().list(board)).views.map((view) => view.id)).toEqual([second.id]);
  } finally {
    await f.close();
  }
});

test("saved view pages preserve configured order and reject another board's cursor", async () => {
  const f = await fixture();
  try {
    const api = f.api();
    const first = (await api.list(board)).views[0]!;
    const second = await api.create(board, { title: "Second" });
    const third = await api.create(board, { title: "Third" });
    await api.reorder(board, [third.id, first.id, second.id]);
    const page = await api.query(board, { limit: 2 });
    expect(page.items.map((view) => view.id)).toEqual([third.id, first.id]);
    expect(page.defaultViewId).toBe(first.id);
    expect(page.next).toBeString();
    await f.reopen();
    const tail = await f.api().query(board, { limit: 2, after: page.next! });
    expect(tail.items.map((view) => view.id)).toEqual([second.id]);
    expect(tail.defaultViewId).toBe(first.id);
    expect(tail.next).toBeNull();
    expect(await f.api().get(board, second.id)).toMatchObject({ title: "Second", boardId: board.id });
    const other = SDK.views(f.records(), {
      kind: "view",
      resolve: () => ({ ...defaults, id: "other-board" }),
    });
    await expect(other.query(board, { limit: 2, after: page.next! })).rejects.toThrow("another records query");
  } finally {
    await f.close();
  }
});

test("removing the final orphan permits fresh defaults when its board returns", async () => {
  const f = await fixture();
  try {
    const api = f.api();
    const first = (await api.list(board)).views[0]!;
    await api.removeOrphaned(board, first.id);
    expect(await f.records().get(first.id)).toBeUndefined();
    await f.reopen();
    const restored = await f.api().list(board);
    expect(restored.views).toHaveLength(1);
    expect(restored.views[0]!.title).toBe(first.title);
    expect(restored.views[0]!.id).not.toBe(first.id);
    expect(restored.defaultViewId).toBe(restored.views[0]!.id);
    expect(await f.records().get(first.id)).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("switching a board's declared storage kind keeps the two sets of saved views independent", async () => {
  const f = await fixture();
  try {
    const old = await f.api().list(board);
    await f.registerKind("other-view");
    const current = SDK.views(f.records(), { kind: "other-view", resolve: () => defaults });
    const initial = await current.list(board);
    expect(initial.views).toHaveLength(1);
    expect(initial.views[0]!.id).not.toBe(old.views[0]!.id);
    await current.update(board, initial.views[0]!.id, { title: "New kind" });
    expect((await f.api().list(board)).views[0]!.title).toBe("Table");
    expect((await current.list(board)).views[0]!.title).toBe("New kind");
  } finally {
    await f.close();
  }
});

test("concurrent local deletion preserves the board's last saved view", async () => {
  const f = await fixture();
  try {
    const api = f.api();
    const first = (await api.list(board)).views[0]!;
    const second = await api.create(board, { title: "Second" });
    const observed = Promise.withResolvers<void>();
    let arrivals = 0;
    const capture = () => {
      const actual = f.records();
      return {
        ...actual,
        query: async (query) => {
          const result = await actual.query(query);
          if (query.where?.type === "view") {
            if (++arrivals === 2) observed.resolve();
            await observed.promise;
          }
          return result;
        },
      } satisfies Records;
    };
    const outcomes = await Promise.allSettled([
      f.api(capture()).remove(board, first.id),
      f.api(capture()).remove(board, second.id),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1);
    expect((await f.api().list(board)).views).toHaveLength(1);
  } finally {
    await f.close();
  }
});

test("invalid view edits preserve existing views and return their validation status", async () => {
  const f = await fixture();
  try {
    const api = f.api();
    const first = (await api.list(board)).views[0]!;
    await expect(api.update(board, first.id, { settings: { viewMode: "board" } })).rejects.toMatchObject({
      status: 400,
    });
    await expect(api.remove(board, "missing-view")).rejects.toMatchObject({ status: 404 });
    await expect(api.setDefault(board, "missing-view")).rejects.toMatchObject({ status: 400 });
    const second = await api.create(board, { title: "Second" });
    await expect(api.reorder(board, [second.id])).rejects.toMatchObject({ status: 400 });
    expect((await api.list(board)).views.map((view) => view.id)).toEqual([first.id, second.id]);
    expect((await api.list(board)).views[0]).toMatchObject({ title: first.title, settings: first.settings });
  } finally {
    await f.close();
  }
});
