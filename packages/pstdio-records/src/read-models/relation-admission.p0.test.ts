import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import { outcome, outcomeKey, requestKey, reviewModel } from "./relation.fixture";
import type { ModelBundle } from "./types";

test("condition literals, nullable descriptor types and source plan/model references validate before registration", () => {
  const condition = structuredClone(reviewModel);
  condition.models.requests.fields = {
    ...condition.models.requests.fields,
    answered: {
      type: "number",
      derive: {
        kind: "condition",
        cases: [{ when: { field: "valid", op: "eq", value: true }, value: "one" }],
        otherwise: 0,
      },
    },
  };
  expect(() => compileModelBundle("planner", condition)).toThrow("Condition literal has the wrong type");
  const nullable = {
    ...structuredClone(reviewModel),
    plans: {
      list: { model: "requests", fields: [], orderBy: [], parameters: { keys: { type: "strings", nullable: true } } },
    },
  };
  expect(() => compileModelBundle("planner", nullable as unknown as ModelBundle)).toThrow(
    "Nullable parameters require",
  );
  const source = structuredClone(reviewModel);
  source.plans = {
    ...source.plans,
    requestsForSelection: {
      ...source.plans.requestsForSelection,
      parameters: { ticketScope: { type: "selection", model: "tickets", plans: ["requestsPage"] } },
    },
  };
  expect(() => compileModelBundle("planner", source)).toThrow("source selection cannot recurse or change");
});

test("item-key extraction uses the trusted reversible row identity and ignores a copied payload key", () => {
  const model = compileModelBundle("planner", reviewModel).models.outcomes;
  const id = "R😀";
  const value = { ...outcome(), requestKey: "copied-ignored" };
  expect(model.extract(value, ["requestKey"], { id: outcomeKey(id), kind: "planner/review-outcome" })).toEqual({
    requestKey: id,
  });
  expect(model.extract(value, ["requestKey"], { id: requestKey(id), kind: "planner/review-outcome" })).toEqual({});
});
