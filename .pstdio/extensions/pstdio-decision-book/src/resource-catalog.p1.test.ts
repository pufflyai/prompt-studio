import { expect, test } from "bun:test";
import { bookFixture } from "./model.fixture";
import { resourceEntries, resourceSelection, resourceSpecs } from "./resource-catalog";

test("book resources have distinct identities and navigate to their own content", () => {
  const book = bookFixture();
  const data = { decisions: [], ...book };
  expect(resourceSpecs.map((item) => item.id)).toEqual(["idea", "decision", "requirement", "chapter"]);
  for (const [type, id] of [
    ["requirement", book.rules[0].ref],
    ["chapter", "2"],
  ] as const) {
    expect(resourceEntries(data, type).some((entry) => entry.id === id)).toBe(true);
    expect(resourceSelection(data, { type, id }, { chapter: 99 }).chapter).toBe(type === "chapter" ? 2 : 1);
  }
});

test("extension chapter and rule resources expose the RBE namespace", () => {
  const book = bookFixture();
  const data = {
    decisions: [],
    ...book,
    chapters: [{ id: 3, title: "Planner", group: "Extensions" as const }],
    rules: [{ ...book.rules[0], chapter: 3, ref: "RBE 3.A.1" }],
  };
  expect(resourceEntries(data, "chapter")[0].label).toBe("RBE3 Planner");
  expect(resourceEntries(data, "requirement")[0].id).toBe("RBE 3.A.1");
  expect(resourceSelection(data, { type: "requirement", id: "RBE 3.A.1" }, {}).chapter).toBe(3);
});
