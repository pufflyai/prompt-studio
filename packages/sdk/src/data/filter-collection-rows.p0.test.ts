import { expect, test } from "bun:test";
import { filterCollectionRows } from "./filter-collection-rows";

test("local collection filters accept plain records and skip unknown fields", () => {
  const rows = [{ state: "archived" }, { state: "active" }];
  const result = filterCollectionRows(
    rows,
    {
      conjunction: "and",
      rules: [
        { attributeId: "status", condition: "is-any-of", value: ["active"] },
        { attributeId: "constructor", condition: "is-empty" },
      ],
    },
    { status: { kind: "enum", field: "state" } },
    (row, key) => Reflect.get(row, key),
  );
  expect(result).toEqual([rows[1]]);
});
