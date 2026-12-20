import { describe, expect, test } from "bun:test";
import {
  extensionKanbanRendererRecordSchema,
  kanbanLaneDisclosureSchema,
  kanbanLanePageMatchesQuery,
  kanbanLanePageSchema,
  kanbanLaneQuerySchema,
} from "./extensions";

describe("extension kanban renderer contracts", () => {
  test("preserves unknown display metadata so the host can report it", () => {
    const record = extensionKanbanRendererRecordSchema.parse({
      id: "recipes",
      extensionId: "example.recipes",
      title: "Recipes",
      queryHandlerId: "recipes.query",
      attributes: [
        {
          id: "contributors",
          label: "Contributors",
          type: { kind: "string" },
          display: { kind: "portrait-stack", itemsAttributeId: "contributorItems" },
        },
      ],
    });

    expect(record.attributes?.[0]?.display).toEqual({
      kind: "portrait-stack",
      itemsAttributeId: "contributorItems",
    });
  });

  test("rejects a badge list without its items attribute", () => {
    const result = extensionKanbanRendererRecordSchema.safeParse({
      id: "recipes",
      extensionId: "example.recipes",
      title: "Recipes",
      queryHandlerId: "recipes.query",
      attributes: [
        {
          id: "contributors",
          label: "Contributors",
          type: { kind: "string" },
          display: { kind: "badge-list" },
        },
      ],
    });

    expect(result.success).toBe(false);
  });
});

test("lane reads are bounded and disclosure addresses one row", () => {
  const scope = { projectId: "p", viewId: "notes.view.board", columnKeys: ["open"] };
  expect(kanbanLaneQuerySchema.parse({ ...scope, limit: 10, cursor: "next" }).cursor).toBe("next");
  const filter = { conjunction: "and", rules: [] };
  const sorts = [{ attributeId: "created", direction: "desc" }];
  expect(kanbanLaneQuerySchema.parse({ ...scope, filter, sorts, limit: 1 })).toMatchObject({ filter, sorts });
  const baseRule = { attributeId: "type", condition: "is-none-of" as const, value: ["epic"] };
  expect(kanbanLanePageSchema.parse({ rows: [], nextCursor: null, baseRule }).baseRule).toEqual(baseRule);
  for (const limit of [0, 101, 1.5]) expect(kanbanLaneQuerySchema.safeParse({ ...scope, limit }).success).toBe(false);
  const lookup = kanbanLaneQuerySchema.parse({ ...scope, limit: 1, rowId: "selected" });
  const row = { id: "selected", columnKey: "open", title: "Selected", rule: baseRule };
  expect(kanbanLanePageMatchesQuery({ rows: [row], nextCursor: null }, lookup)).toBe(true);
  expect(kanbanLanePageMatchesQuery({ rows: [{ ...row, id: "other" }], nextCursor: null }, lookup)).toBe(false);
  expect(kanbanLanePageMatchesQuery({ rows: [], nextCursor: "another-page" }, lookup)).toBe(false);
  expect(kanbanLaneDisclosureSchema.safeParse(scope).success).toBe(false);
  expect(kanbanLanePageSchema.safeParse({ rows: [{ title: "Missing identity" }], nextCursor: null }).success).toBe(
    false,
  );
});
