import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_TAGS } from "planner/testing/records";
import type { CollectionPage, KanbanRendererQueryParams } from "pst-api-contracts/extension-kernel";
import { openRecordStore } from "pst-db/test-fixtures";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";
import { projectCard, ticket } from "./planner-host.fixture";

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
      const focus = await app.query(view("Generated focus", 50));
      expect(focus.rows.map((row) => row.id)).toEqual(Array.from({ length: 25 }, (_, i) => `row-${24 - i}`));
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
      await expect(app.query(view(search, 50, { ...first.page!, revision: updated.page!.revision }))).rejects.toThrow(
        "cursor is stale",
      );
      const restart = view(search, 50);
      restart.page!.offset = 50;
      const window = await app.query(restart);
      expect(window.rows.map((r) => r.id)).toEqual(second.rows.map((r) => r.id));
      expect(window.page?.revision).toBe(updated.page?.revision);
      expect(window.page?.cursor).toBeTruthy();
      const continuation = view(search, 50, window.page);
      continuation.page!.offset = 100;
      const third = await app.query(continuation);
      expect(third.rows.map((r) => r.id)).toEqual(Array.from({ length: 50 }, (_, i) => `row-${899 - i}`));
      restart.page!.offset = 970;
      const tail = await app.query(restart);
      expect(tail.rows.map((row) => row.id)).toEqual(["row-29", "row-28", "row-27", "row-26", "row-25"]);
      expect(tail.page?.cursor).toBeNull();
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
test("the worker searches through off-page parents and resolves blockers without leaking stale paths", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-tree-"));
  const seed = (i: number) => {
    const row = card(i);
    const parentId = [null, "row-0", "row-1", "unknown", "row-5", "row-4", null, null, null, null][i];
    const waiting = i >= 7 ? "Complete P-7006 before implementing this dependent contract." : null;
    const blockedReason = i === 2 ? "Needs a decision" : waiting;
    return {
      ...row,
      replace: {
        ...row.replace,
        parentId,
        statusId: i === 6 ? "done" : "ready",
        blockedReason,
        dependsOn: ({ 7: ["row-6"], 8: ["p-7006"] } as Record<number, string[]>)[i] ?? [],
      },
    };
  };
  try {
    await createCommandProject(root, 10, { ticket: seed, tags: DEFAULT_TAGS.map((seed) => seed()) });
    {
      await using app = await openDispatch(root);
      const result = await app.query(view("P-7000", 1));
      expect(result.page?.filteredTotal).toBe(3);
      expect(result.rows[0]).toMatchObject({ id: "row-2", attributes: { id: "P-7000 / P-7001 / P-7002" } });
      expect(result.rows[0]?.resource).toMatchObject({
        metadata: { resourceParent: { id: "row-1", metadata: { resourceParent: { id: "row-0" } } } },
      });
      const missing = await app.query(view("P-7003", 1));
      expect(missing.rows[0]?.attributes.id).toBe("P-7003");
      const cycle = await app.query(view("P-7004", 2));
      expect(cycle.rows.map((row) => row.attributes.id)).toEqual(["P-7004 / P-7005", "P-7005 / P-7004"]);
      const counts = await app.query(view("", 0));
      expect(counts.page?.statistics?.needsAttention).toMatchObject({
        values: expect.arrayContaining([
          expect.objectContaining({ label: "yes", count: 2 }),
          expect.objectContaining({ label: "no", count: 7 }),
        ]),
      });
    }
    // Inject an ancestor edit at the record boundary. The command adapter
    // deliberately accepts status moves only. Leave row-2 untouched.
    {
      using writer = openRecordStore({
        authority: "local",
        scope: { workbenchId: "p", extensionId: "pstdio.planner", accountId: "account" },
        path: join(root, "records.sqlite"),
        layout: "cards/3",
        project: projectCard((id) => (id === "row-1" ? { shorthand: "P-7001" } : null)),
        verifyComplete: async () => {
          throw Error("unexpected asset");
        },
      });
      const before = await writer.read(ticket(2).recordId);
      await writer.commit({
        operationId: "reparent",
        edits: [{ recordId: ticket(1).recordId, set: { "/parentId": "row-3" } }],
      });
      expect(await writer.read(ticket(2).recordId)).toEqual(before);
    }
    await using reopened = await openDispatch(root);
    expect((await reopened.query(view("P-7000", 1))).page?.filteredTotal).toBe(1);
    expect((await reopened.query(view("P-7001", 1))).rows[0]?.attributes.id).toBe("P-7003 / P-7001 / P-7002");
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);
