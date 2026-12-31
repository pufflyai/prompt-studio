import { expect, test } from "bun:test";
import { bookFixture } from "./model.fixture";
import { resourceEntries, resourceSelection, resourceSpecs } from "./resource-catalog";

test("book resources have distinct identities and navigate to their own content", () => {
  const book = bookFixture();
  const data = { decisions: [], ...book };
  expect(resourceSpecs.map((item) => item.id)).toEqual(["idea", "decision", "rule", "chapter", "guideline"]);
  for (const [type, id] of [
    ["rule", book.rules[0].ref],
    ["chapter", "2"],
  ] as const) {
    expect(resourceEntries(data, type).some((entry) => entry.id === id)).toBe(true);
    expect(resourceSelection(data, { type, id }, { chapter: 99 }).chapter).toBe(type === "chapter" ? 2 : 1);
  }
});

test("idea links resolve after a chapter moves to another category", () => {
  const book = bookFixture();
  const data = {
    decisions: [],
    ...book,
    chapters: [{ id: 3, title: "Planner", group: "Extensions" as const }],
    rules: [{ ...book.rules[0], chapter: 3 }],
  };
  expect(resourceEntries(data, "chapter")[0].label).toBe("Planner");
  expect(resourceEntries(data, "rule")[0].id).toBe("D-011");
  expect(resourceEntries(data, "rule")[0].text).toContain("IDEA-011");
  expect(resourceSelection(data, { type: "rule", id: "IDEA-011" }, {}).chapter).toBe(3);
});
