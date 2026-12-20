import { expect, spyOn, test } from "bun:test";
import { profileFixture } from "./profiles.fixture";
import type { ModelBundle } from "./types";

const bundle: ModelBundle = {
  id: "page-fields",
  version: 1,
  models: {
    tickets: {
      kinds: ["planner/ticket"],
      fields: {
        logical: { type: "string", role: "key", path: ["id"] },
        title: {
          type: "string",
          role: "projection",
          path: ["content"],
          derive: { kind: "markdownTitle", fallbackPath: ["title"], empty: "Untitled" },
        },
        tags: { type: "object", role: "projection", path: ["tags"] },
        links: { type: "array", role: "projection", path: ["links"] },
      },
    },
  },
  plans: {
    all: { model: "tickets", orderBy: [{ field: "logical", direction: "asc" }], fields: ["logical", "title", "tags"] },
    related: {
      model: "tickets",
      orderBy: [{ field: "logical", direction: "asc" }],
      where: { field: "links", op: "overlaps", value: ["target"] },
      fields: ["logical", "title"],
    },
  },
};

test("page fields read only selected rows without staging copied documents and respect the read token", async () => {
  const f = await profileFixture(bundle, [
    { id: "A", content: "# Alpha\nbody", tags: { a: 1 } },
    { id: "B", title: "Beta", tags: null },
  ]);
  try {
    const publish = spyOn(f.engine.storage.values, "publish");
    const prepared = await f.select();
    try {
      const { selection } = prepared;
      const first = await f.engine.project({ selection, limit: 1 });
      expect(first.rows.map((row) => row.fields)).toEqual([{ logical: "A", title: "Alpha", tags: { a: 1 } }]);
      expect(first.after).toBeString();
      expect(
        (await f.engine.project({ selection, after: first.after, fields: ["title", "tags"] })).rows[0]?.fields,
      ).toEqual({ title: "Beta", tags: null });
      expect(publish).not.toHaveBeenCalled();
      await expect(f.engine.project({ selection, fields: ["links"] })).rejects.toMatchObject({
        code: "model_input_invalid",
      });
      await f.put("planner:000000", { id: "A", content: "# Updated" });
      await expect(f.engine.project({ selection })).rejects.toMatchObject({ code: "model_read_stale" });
    } finally {
      await prepared.close();
    }
  } finally {
    await f.close();
  }
});
test("membership selection indexes links and still projects the current title for the matching row", async () => {
  const f = await profileFixture(bundle, [
    { id: "A", links: [] },
    { id: "B", content: "# Bravo", links: ["target"] },
  ]);
  try {
    const prepared = await f.select("related");
    try {
      const page = await f.engine.project({ selection: prepared.selection });
      expect(page.rows.map((row) => row.fields)).toEqual([{ logical: "B", title: "Bravo" }]);
    } finally {
      await prepared.close();
    }
  } finally {
    await f.close();
  }
});
