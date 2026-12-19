import { expect, test } from "bun:test";
import { readModelHostFixture } from "./read-models.fixture";

test("the public Records facade exposes the owner's declared model and commit observation", async () => {
  const f = await readModelHostFixture();
  try {
    await f.seed(f.owner, "one", { id: "logical-one", status: "todo", position: "a", points: 3 });
    const records = f.records.forOwner(f.owner);
    expect(typeof records.readModels?.prepare).toBe("function");
    const prepared = await records.readModels.prepare({
      bundle: "tasks",
      parameters: { statuses: ["todo", "done"] },
    });
    try {
      const selected = await records.readModels.select({ binding: prepared.binding, plan: "all" });
      const page = await records.readModels.project({ selection: selected.selection, fields: ["logical"] });
      expect(page.rows).toEqual([{ id: "one", fields: { logical: "logical-one" } }]);
      expect(page.observed).toBe(selected.observed);
      const summary = await records.readModels.summarize({ selection: selected.selection, summary: "groups" });
      expect(summary.count).toBe(1);
      expect(summary.metrics).toEqual({ sum: 3 });
      await records.readModels.validate({ at: page.at });
    } finally {
      await prepared.close();
    }
  } finally {
    await f.close();
  }
});
