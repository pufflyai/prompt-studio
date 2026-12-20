import { expect, test } from "bun:test";
import { type ReferenceResults, searchReferences } from "./reference-results";

const session = { id: "session", label: "Draft", description: "Sessions", select: () => "#Draft" };

test("a cached session keeps its highlight and gets the latest status and selection data", async () => {
  const results: ReferenceResults[] = [];
  const fresh = { ...session, icon: "check", rowIcon: "complete", target: "new" };
  await searchReferences(
    "Draft",
    async (_, __, page) => {
      page?.progress?.([{ ...session, icon: "loader", rowIcon: "running" }]);
      return [fresh];
    },
    new AbortController().signal,
    (result) => results.push(result),
  );
  const settled = results.at(-1)!.options[0]!;
  expect(settled).toBe(results[0]!.options[0]!);
  expect(settled.suggestion).toEqual(fresh);
});

test("an empty partial response keeps searching until a match arrives or the search ends", async () => {
  const results: ReferenceResults[] = [];
  await searchReferences(
    "Draft",
    async (_, __, page) => {
      page?.progress?.([]);
      page?.progress?.([session]);
      page?.progress?.([]);
      return [];
    },
    new AbortController().signal,
    (result) => results.push(result),
  );
  expect(results.map(({ pending, options }) => [pending, options.length])).toEqual([
    [true, 0],
    [false, 1],
    [true, 0],
    [false, 0],
  ]);
});
