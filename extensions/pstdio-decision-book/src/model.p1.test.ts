import { describe, expect, test } from "bun:test";
import {
  applyOperations,
  type Book,
  bookSchema,
  operationIssues,
  parseBook,
  reconcileOperations,
  serializeBook,
} from "./model";
import { bookFixture } from "./model.fixture";

describe("repository rule changes", () => {
  test("applies ADD AMEND MOVE REMOVE without changing the input revision", () => {
    const book = bookFixture();
    const [a, b, c] = book.rules;
    const added = { ...a, ref: "D-014", title: "Fourth" };
    const operations = [
      { type: "AMEND" as const, before: a, after: { ...a, statement: "New statement" } },
      { type: "ADD" as const, before: null, after: added },
      { type: "MOVE" as const, before: b, after: { ...b, chapter: 2 } },
      { type: "REMOVE" as const, before: c, after: null },
    ];
    const changed = applyOperations(book, operations);
    expect(changed.rules.map((x) => x.ref)).toEqual([a.ref, b.ref, added.ref]);
    expect(changed.rules[0].statement).toBe("New statement");
    expect(changed.rules[1].chapter).toBe(2);
    expect(changed.retired).toContain(c.ref);
    expect(book.rules).toEqual([a, b, c]);
  });
  test("rejects stale targets, retired references, bad levels and broken relationships", () => {
    const book = bookFixture();
    const before = book.rules[0];
    expect(() =>
      applyOperations({ ...book, rules: [{ ...before, statement: "new" }, ...book.rules.slice(1)] }, [
        { type: "AMEND", before, after: { ...before, title: "Edit" } },
      ]),
    ).toThrow("changed");
    expect(() =>
      applyOperations({ ...book, retired: ["D-014"] }, [
        { type: "ADD", before: null, after: { ...before, ref: "D-014" } },
      ]),
    ).toThrow("retired");
    expect(bookSchema.safeParse({ ...book, rules: [{ ...before, level: 4 }] }).success).toBe(false);
    expect(
      operationIssues(book, [{ type: "AMEND", before, after: { ...before, related: ["D-999"] } }]).join(" "),
    ).toContain("reference");
  });
  test("unrelated changes do not stale a target and reconciliation preserves identity", () => {
    const book = bookFixture();
    const before = book.rules[0];
    const operations = [{ type: "AMEND" as const, before, after: { ...before, statement: "Proposed" } }];
    const branch = { ...book, rules: book.rules.map((r, i) => (i === 1 ? { ...r, title: "Other edit" } : r)) };
    expect(operationIssues(branch, operations)).toEqual([]);
    const changed = { ...branch, rules: [{ ...before, statement: "Current" }, ...branch.rules.slice(1)] };
    const reconciled = reconcileOperations(changed, operations);
    expect(reconciled[0].before?.statement).toBe("Current");
    expect(reconciled[0].after?.ref).toBe(before.ref);
    expect(applyOperations(changed, reconciled).rules[0].statement).toBe("Proposed");
  });
});

test("stored amendments remain applicable after record storage reorders object keys", () => {
  const book = bookFixture();
  const before = book.rules[0];
  const reordered = Object.fromEntries(Object.entries(before).sort(([a], [b]) => a.localeCompare(b))) as typeof before;
  expect(
    operationIssues(book, [{ type: "AMEND", before: reordered, after: { ...reordered, title: "Changed" } }]),
  ).toEqual([]);
});


test("universal IDs survive moving between categories", () => {
  const book: Book = bookFixture();
  book.chapters.push({ id: 3, title: "Planner", group: "Extensions" }, { id: 4, title: "Navigation", group: "Workbench" });
  const before = book.rules[0];
  for (const chapter of [3, 4]) {
    const after = { ...before, chapter };
    const moved = applyOperations(book, [{ type: "MOVE", before, after }]);
    expect(parseBook(serializeBook(moved)).rules[0]).toEqual(after);
  }
  expect(() => applyOperations(book, [{ type: "AMEND", before, after: { ...before, ref: "D-029" } }])).toThrow();
});

test("the book accepts only universal references, including retired numbers", () => {
  const book = bookFixture();
  const rule = book.rules[0];
  expect(bookSchema.safeParse({ ...book, rules: [{ ...rule, legacyRef: "RB 1.A.1" }] }).success).toBe(false);
  for (const id of ["D-000", "D-0011", "D-11", "IDEA-011", "RBE 3.A.1"]) {
    expect(bookSchema.safeParse({ ...book, retired: [id] }).success).toBe(false);
    expect(bookSchema.safeParse({ ...book, rules: [{ ...rule, ref: id }] }).success).toBe(false);
  }
});
