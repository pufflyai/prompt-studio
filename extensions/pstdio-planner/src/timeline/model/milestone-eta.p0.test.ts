import { expect, test } from "bun:test";
import { milestoneEta } from "./milestone-eta";

const tags = [
  {
    id: "default-complexity",
    name: "Complexity",
    options: [
      { id: "simple", sortOrder: 0 },
      { id: "moderate", sortOrder: 1 },
      { id: "complex", sortOrder: 2 },
    ],
  },
];
const rows = [
  { id: "done", done: true, tagIds: ["simple"] },
  { id: "open", done: false, tagIds: ["complex"] },
];
const pace = { msPerComplexity: 2 * 60 * 60 * 1000, startedAt: "2026-10-13T10:00:00.000Z" };

test("renaming the standard complexity property preserves its forecast", () => {
  expect(
    milestoneEta(
      rows,
      tags.map((tag) => ({ ...tag, name: "Effort" })),
      pace,
    )?.remainingMs,
  ).toBe(6 * 60 * 60 * 1000);
});

test("milestone ETA projects remaining complexity at the observed pace", () => {
  expect(milestoneEta(rows, tags, pace)).toMatchObject({
    remainingMs: 6 * 60 * 60 * 1000,
    completedComplexity: 1,
    totalComplexity: 4,
    startedAt: "2026-10-13T10:00:00.000Z",
  });
});

test("milestone ETA waits for a pace unless the milestone is finished", () => {
  expect(milestoneEta(rows, tags, null)).toBeNull();
  expect(milestoneEta([], tags, pace)).toBeNull();
  expect(
    milestoneEta(
      rows.map((row) => ({ ...row, done: true })),
      tags,
      null,
    )?.remainingMs,
  ).toBe(0);
});

test("milestone ETA supports configured complexity identities and unclassified tickets", () => {
  expect(milestoneEta([{ ...rows[0]!, tagIds: [] }, rows[1]!], tags, pace)).toMatchObject({
    completedComplexity: 2,
    totalComplexity: 5,
    remainingMs: 6 * 60 * 60 * 1000,
  });
  expect(milestoneEta(rows, [], pace)).toMatchObject({
    completedComplexity: 1,
    totalComplexity: 2,
    remainingMs: 2 * 60 * 60 * 1000,
  });
});
