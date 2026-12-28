import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TAGS } from "planner/testing/records";
import type { CollectionPage, KanbanRendererQueryParams } from "pst-api-contracts/extension-kernel";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";
import { ticket } from "./planner-host.fixture";

function card(i: number) {
  const row = ticket(i);
  return {
    ...row,
    replace: {
      ...row.replace,
      title: `Generated ${i < 25 ? "focus" : "background"} ${i + 1}`,
      statusId: "ready",
      createdAt: new Date(Date.UTC(2026, 0, 1, 1, 1, i)).toISOString(),
      dependsOn: i >= 5 ? [`row-${i - 5}`] : [],
    },
  };
}
const view = (
  search: string,
  limit: number,
  previous?: CollectionPage,
): Omit<KanbanRendererQueryParams, "renderer"> => {
  const fields = ["title", "id", "status"];
  return {
    page: {
      fields: limit ? fields : [],
      searchFields: fields,
      limit,
      search,
      offset: previous ? 50 : 0,
      ...(previous ? { cursor: previous.cursor!, revision: previous.revision } : {}),
    },
    settings: { viewMode: "list", rowGrouping: "none", columnGrouping: "status", displayProperties: ["id", "status"] },
    filter: {
      conjunction: "and",
      rules: [
        { attributeId: "archived", condition: "is-any-of", value: ["active"] },
        { attributeId: "status", condition: "is-any-of", value: ["ready", "in-progress"] },
        { attributeId: "priority", condition: "is-none-of", value: ["default-priority-low"] },
      ],
    },
    sorts: [{ attributeId: "created", direction: "desc" }],
  };
};

test("the Planner view worker returns a continuation and keeps a moved search result through reopen", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-board-"));
  const search = "Generated background";
  try {
    await createCommandProject(root, 1000, { ticket: card, tags: DEFAULT_TAGS.map((seed) => seed()) });
    {
      await using app = await openDispatch(root);
      const initial = await app.query(view("", 50));
      expect(initial.page).toMatchObject({ total: 1000, filteredTotal: 1000 });
      const first = await app.query(view(search, 50));
      const counts = await app.query(view(search, 0));
      expect(counts.rows).toHaveLength(0);
      expect(counts.page).toMatchObject({ total: 1000, filteredTotal: 975, cursor: null });
      expect(counts.page?.statistics?.needsAttention).toBeDefined();
      expect(first.page?.cursor).toBeTruthy();
      const second = await app.query(view(search, 50, first.page));
      expect(second.page?.revision).toBe(first.page?.revision);
      expect([...first.rows, ...second.rows].map((row) => row.id)).toEqual(
        Array.from({ length: 100 }, (_, i) => `row-${999 - i}`),
      );
      const row = first.rows[21]!;
      expect(row).toMatchObject({ id: "row-978", attributes: { status: "ready" } });
      await app.move(row.id, "In Progress");
      const updated = await app.query(view(search, 50));
      expect(updated.rows[21]).toMatchObject({ id: row.id, attributes: { status: "in-progress" } });
      expect(updated.page?.revision).not.toBe(first.page?.revision);
      await expect(app.query(view(search, 50, first.page))).rejects.toThrow("revision is stale");
    }
    await using next = await openDispatch(root);
    expect(await next.get("row-978")).toMatchObject({ statusId: "in-progress", title: "Generated background 979" });
    expect((await next.query(view(search, 50))).rows[21]).toMatchObject({
      id: "row-978",
      attributes: { status: "in-progress" },
    });
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
