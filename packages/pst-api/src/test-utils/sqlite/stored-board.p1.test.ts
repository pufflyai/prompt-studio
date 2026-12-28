import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { boardViewSchema } from "pst-api-contracts";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";
import { ticket } from "./planner-host.fixture";

test("Planner reopens the selected saved view and applies its status filter to live tickets", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-views-"));
  try {
    await createCommandProject(root, 180, {
      tags: [],
      ticket(i) {
        const row = ticket(i);
        return {
          ...row,
          replace: { ...row.replace, createdAt: new Date(Date.UTC(2026, 0, 1, 1, 1, i)).toISOString() },
        };
      },
    });
    const board = "boards/pstdio.planner.view.tickets/views";
    let id: string;
    let sortedId: string;
    const sorts = [{ attributeId: "created", direction: "desc" as const }];
    {
      await using app = await openDispatch(root);
      await app.start();
      const response = await app.views(board, "POST", {
        title: "Ready",
        filter: { conjunction: "and", rules: [{ attributeId: "status", condition: "is-any-of", value: ["ready"] }] },
        sorts: [],
        settings: {
          viewMode: "list",
          rowGrouping: "none",
          columnGrouping: "status",
          displayProperties: ["id", "status"],
        },
      });
      expect(response.status).toBe(201);
      id = boardViewSchema.parse(await response.json()).id;
      expect((await app.views(`board-views/${id}`, "PATCH", { title: "Ready here" })).status).toBe(200);
      const copy = await app.views(board, "POST", { title: "Newest", copyFrom: id, sorts });
      expect(copy.status).toBe(201);
      sortedId = boardViewSchema.parse(await copy.json()).id;
      expect((await app.views(`${board}/default`, "PUT", { viewId: id })).status).toBe(200);
      expect(
        app.eventBus.getSince(0).findLast((event) => event.table === "board_default_views" && event.op === "set")?.data,
      ).toMatchObject({ default_view_id: id, project_id: "p", extension_instance_id: "pstdio.planner" });
    }
    await using app = await openDispatch(root);
    await app.start();
    const first = (await (await app.views(`${board}/query?limit=1`)).json()) as {
      defaultViewId: string;
      items: { id: string }[];
    };
    expect(first.defaultViewId).toBe(id);
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.id).not.toBe(id);
    const path = `board-views/${first.defaultViewId}`;
    const selected = boardViewSchema.parse(await (await app.views(path)).json());
    expect(selected.title).toBe("Ready here");
    if (!("viewMode" in selected.settings)) throw Error("Expected list");
    const params = {
      settings: selected.settings,
      filter: selected.filter,
      sorts: selected.sorts,
      page: { fields: ["title", "status", "id"], search: "", offset: 0, limit: 50 },
    };
    const result = await app.query(params);
    const ids = Array.from({ length: 60 }, (_, i) => `row-${3 * i}`);
    expect(result.rows.map((row) => row.id)).toEqual(ids.slice(0, 50));
    const sorted = boardViewSchema.parse(await (await app.views(`board-views/${sortedId}`)).json());
    expect(sorted.sorts).toEqual(sorts);
    expect(sorted.filter).toEqual(selected.filter);
    const newest = await app.query({ ...params, sorts: sorted.sorts, filter: sorted.filter });
    expect(newest.rows.map((row) => row.id)).toEqual([...ids].reverse().slice(0, 50));
    expect(result.page?.cursor).toBeTruthy();
    const next = {
      ...params,
      page: { ...params.page, offset: 50, cursor: result.page!.cursor!, revision: result.page!.revision },
    };
    expect((await app.query(next)).rows.map((row) => row.id)).toEqual(ids.slice(50));
    await app.move("row-0", "Done");
    await expect(app.query(next)).rejects.toThrow("revision is stale");
    expect((await app.query(params)).rows.map((row) => row.id)).toEqual(ids.slice(1, 51));
    app.work.freeze("p");
    await expect(app.views(path, "DELETE")).rejects.toThrow("removing");
    app.work.release("p");
    app.work.hide("p");
    await expect(app.views(path)).rejects.toThrow("Unavailable");
    app.work.release("p");
    expect((await app.views(path)).status).toBe(200);
    expect((await app.views(path, "DELETE")).status).toBe(200);
    expect((await app.views(path)).status).toBe(404);
    expect(await (await app.views(`${board}/query`)).json()).not.toMatchObject({ defaultViewId: id });
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
