import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import { ticketModel } from "./engine.fixture";
import type { ModelBundle } from "./types";

const compile = (bundle: unknown) => compileModelBundle("planner", bundle as ModelBundle, { statuses: ["todo"] });

test("an unknown model recipe cannot become an admitted ordinary scalar model", () => {
  const bundle = structuredClone(ticketModel);
  const model = { ...bundle.models.tickets, recursiveLookup: { field: "status" } };
  expect(() => compile({ ...bundle, models: { tickets: model } })).toThrow();
});

test("an unknown field recipe member cannot be silently ignored", () => {
  const bundle = structuredClone(ticketModel);
  const model = bundle.models.tickets;
  expect(() =>
    compile({
      ...bundle,
      models: {
        tickets: { ...model, fields: { ...model.fields, status: { ...model.fields.status, transform: "other" } } },
      },
    }),
  ).toThrow();
});

test("an unknown named-plan constraint cannot be silently discarded", () => {
  const bundle = structuredClone(ticketModel);
  expect(() =>
    compile({
      ...bundle,
      plans: { ...bundle.plans, all: { ...bundle.plans.all, scopeRelation: "unfinished" } },
    }),
  ).toThrow();
});

test("a bundle with no source model or named plan cannot claim preparation readiness", () => {
  expect(() => compile({ id: "empty", version: 1, models: {}, plans: {} })).toThrow();
});

test("a mixed expression shape cannot discard its extra recipe branch", () => {
  const bundle = structuredClone(ticketModel);
  const model = bundle.models.tickets;
  expect(() =>
    compile({
      ...bundle,
      models: {
        tickets: {
          ...model,
          fields: {
            ...model.fields,
            checked: {
              type: "boolean",
              derive: { kind: "expression", expression: { literal: true, field: "missing-project-field" } },
            },
          },
        },
      },
    }),
  ).toThrow();
});
