import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";

const project = (field: unknown) =>
  compileModelBundle("planner", {
    id: "normalization",
    version: 1,
    models: { ticket: { kinds: ["planner/ticket"], fields: { value: field } } },
    plans: { all: { model: "ticket", fields: ["value"], orderBy: [] } },
  }).models.ticket;

test("dependency string lists preserve the legacy scalar, trim, exclusion and mixed-array rules", () => {
  const model = project({
    type: "array",
    path: ["dependencies"],
    derive: { kind: "stringList", trim: true, exclude: ["[]"] },
  });
  expect(model.extract({ dependencies: "  T-1 " }).value).toEqual(["T-1"]);
  expect(model.extract({ dependencies: [" T-1 ", "", "[]", "T-1"] }).value).toEqual(["T-1", "T-1"]);
  expect(model.extract({ dependencies: ["T-1", 7] }).value).toEqual([]);
  expect(model.extract({ dependencies: null }).value).toEqual([]);
});

test("selection projection preserves independent option removals and a converted scalar", () => {
  const model = project({ type: "object", path: ["tags"], derive: { kind: "selections", selectionPath: ["choices"] } });
  expect(
    model.extract({
      tags: { topic: ["old", "keep"], converted: "legacy" },
      choices: {
        topic: { type: "multi", options: { old: false, new: true } },
        converted: { type: "multi", value: "new", replacedValue: "legacy", options: { legacy: false } },
      },
    }).value,
  ).toEqual({ topic: ["keep", "new"], converted: ["new"] });
});

test("generic alias arrays retain exact string members beside other JSON values", () => {
  const aliases = [7, "T-old", null, { prior: true }, "T-old"];
  expect(project({ type: "array", path: ["aliases"] }).extract({ aliases }).value).toEqual(aliases);
});

test("selection members distinguish properties, removed values, quotes and empty selections", () => {
  const derive = { kind: "selections", selectionPath: ["choices"], mode: "members" };
  const model = project({ type: "array", path: ["tags"], derive });
  const value = model.extract({
    tags: { 'a/"': ["removed", "same"], b: "same", c: [] },
    choices: { 'a/"': { type: "multi", options: { removed: false, new: true } } },
  }).value;
  expect(value).toEqual(
    [['a/"'], ['a/"', "same"], ['a/"', "new"], ["b"], ["b", "same"], ["c"]].map((pair) => JSON.stringify(pair)),
  );
  expect(() => project({ type: "object", path: ["tags"], derive })).toThrow();
  expect(() => project({ type: "array", path: ["tags"], derive: { ...derive, mode: "unknown" } })).toThrow();
});
