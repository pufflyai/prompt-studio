import { expect, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import type { ModelBundle } from "./types";

test("Planner's calendar-only metadata recipe receives its captured source-path value", () => {
  const bundle: ModelBundle = {
    id: "calendar-flag",
    version: 1,
    models: {
      ticket: {
        kinds: ["planner/ticket"],
        fields: {
          calendar: {
            type: "boolean",
            path: ["createdAt"],
            derive: {
              kind: "expression",
              expression: {
                op: "eq",
                args: [{ op: "length", args: [{ variable: "value" }] }, { literal: 10 }],
              },
            },
          },
        },
      },
    },
    plans: { dates: { model: "ticket", fields: ["calendar"], orderBy: [] } },
  };
  const model = compileModelBundle("planner", bundle).models.ticket;
  expect(model.extract({ createdAt: "2026-12-12" }).calendar).toBe(true);
  expect(model.extract({ createdAt: "2026-12-12T12:00:00Z" }).calendar).toBe(false);
});
