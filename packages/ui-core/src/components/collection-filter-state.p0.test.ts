import { expect, test } from "bun:test";
import { equalFilters, filterOperator, matchesFilter, setFilterValues } from "./collection-filter-state";

test("existing filters default to Is and Is not excludes every chosen value", () => {
  const filter = { match: "all", values: { status: ["Ready", "Review"], owner: ["Ari"] } } as const;
  const source = {
    match: filter.match,
    values: { status: [...filter.values.status], owner: [...filter.values.owner] },
  };
  expect(matchesFilter(source, { status: "Review", owner: "Ari" })).toBe(true);
  const inverse = { ...source, operators: { status: "is-not" } } as const;
  expect(matchesFilter(inverse, { status: "Review", owner: "Ari" })).toBe(false);
  expect(matchesFilter(inverse, { status: "Running", owner: "Ari" })).toBe(true);
  expect(matchesFilter(inverse, { status: "Running", owner: "Mira" })).toBe(false);
  expect(matchesFilter({ ...inverse, match: "any" }, { status: "Running", owner: "Mira" })).toBe(true);
  expect(equalFilters(source, inverse)).toBe(false);
  expect(equalFilters(source, { ...source, operators: { status: "is" } })).toBe(true);
  expect(filterOperator(setFilterValues(inverse, "status", []), "status")).toBe("is");
});
