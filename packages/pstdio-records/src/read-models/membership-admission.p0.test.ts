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

test("conditional review sums retain their scalar boundary rather than acquire an unprepared array predicate", () => {
  const definition = bundle();
  const metric = {
    ...definition,
    plans: {
      all: {
        ...definition.plans.all,
        summaries: {
          count: {
            metrics: {
              count: { operation: "sum", field: "count", when: { field: "aliases", op: "overlaps", value: ["old"] } },
            },
          },
        },
      },
    },
  };
  expect(failure(metric)).toMatchObject({ code: "model_shape_unsupported" });
});
