import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";

const bundle = () => ({
  id: "membership-boundary",
  version: 1,
  models: {
    ticket: {
      kinds: ["planner/ticket"],
      fields: {
        aliases: { type: "array", path: ["aliases"] },
        title: { type: "string", path: ["title"] },
        status: { type: "string", role: "key", path: ["status"] },
        count: { type: "number", derive: { kind: "expression", expression: { literal: 1 } } },
      },
    },
  },
  plans: { all: { model: "ticket", fields: [], orderBy: [] } },
});

test("an admitted member field does not also admit unrelated array emptiness predicates", () => {
  const definition = bundle();
  const mixed = {
    ...definition,
    plans: {
      all: {
        ...definition.plans.all,
        where: {
          all: [
            { field: "aliases", op: "overlaps", value: ["old"] },
            { field: "aliases", op: "empty" },
          ],
        },
      },
    },
  };
  expect(failure(mixed)).toMatchObject({ code: "model_shape_unsupported" });
});

const failure = (definition: unknown) => {
  try {
    compileModelBundle("planner", definition);
  } catch (error) {
    return error;
  }
};

test("a scalar membership and overlap conjunction is refused before its layout is admitted", () => {
  const definition = bundle();
  const scalar = { field: "logical", op: "in", value: { parameter: "ids" } };
  const overlap = { field: "aliases", op: "overlaps", value: { parameter: "refs" } };
  for (const all of [
    [scalar, overlap],
    [overlap, scalar],
  ]) {
    const mixed = {
      ...definition,
      models: {
        ticket: {
          ...definition.models.ticket,
          fields: {
            ...definition.models.ticket.fields,
            logical: { type: "string", role: "key", path: ["id"] },
          },
        },
      },
      plans: {
        all: {
          ...definition.plans.all,
          parameters: { ids: { type: "strings" }, refs: { type: "strings" } },
          where: { all },
        },
      },
    };
    expect(failure(mixed)).toMatchObject({ code: "model_shape_unsupported" });
  }
});

test("array overlap is not silently admitted as an unrelated maintained scalar condition", () => {
  const definition = bundle();
  const condition = {
    ...definition,
    models: {
      ticket: {
        ...definition.models.ticket,
        fields: {
          ...definition.models.ticket.fields,
          flag: {
            type: "boolean",
            derive: {
              kind: "condition",
              cases: [{ when: { field: "aliases", op: "overlaps", value: ["old"] }, value: true }],
              otherwise: false,
            },
          },
        },
      },
    },
  };
  expect(failure(condition)).toMatchObject({ code: "model_input_invalid" });
});

const conditionalSum = (when: unknown) => {
  const definition = bundle();
  return {
    ...definition,
    plans: {
      all: {
        ...definition.plans.all,
        summaries: { count: { metrics: { count: { operation: "sum", field: "count", when } } } },
      },
    },
  };
};

test("conditional review sums refuse unprepared array predicates", () => {
  const metric = conditionalSum({ field: "aliases", op: "overlaps", value: ["old"] });
  expect(failure(metric)).toMatchObject({ code: "model_shape_unsupported" });
});

test("conditional sums check presence only on stored scalar fields, including nested predicates", () => {
  for (const op of ["missing", "empty", "notEmpty"]) {
    for (const field of ["title", "aliases"]) {
      const predicate = { field, op };
      for (const when of [predicate, { not: { any: [predicate] } }])
        expect(failure(conditionalSum(when))).toMatchObject({ code: "model_shape_unsupported" });
    }
    expect(failure(conditionalSum({ field: "status", op }))).toBeUndefined();
  }
});
