import { expect, test } from "bun:test";
import type { JsonObject } from "../core/types";
import { dateProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { observeRelationPlans } from "./relation-plans.fixture";

const source = dateProfileDefinition();
const definition = {
  ...source,
  inputs: {
    ...source.inputs,
    needle: { type: "string", source: "parameter" },
    dates: { type: "object", source: "parameter" },
  },
  models: {
    tickets: {
      ...source.models.tickets,
      fields: {
        ...source.models.tickets!.fields,
        title: {
          type: "string",
          path: ["content"],
          derive: { kind: "markdownTitle", fallbackPath: ["title"], empty: "Untitled" },
        },
        matches: {
          type: "boolean",
          derive: {
            kind: "expression",
            expression: { op: "textContains", args: [{ field: "title" }, { parameter: "needle" }] },
          },
        },
        due: {
          type: "string",
          derive: { kind: "expression", expression: { get: { parameter: "dates" }, key: { field: "logical" } } },
        },
        day: { type: "number", derive: { kind: "date", field: "due", viewerParameter: "dateViewer", part: "day" } },
      },
    },
  },
  plans: {
    all: {
      model: "tickets",
      fields: ["logical", "day"],
      where: { field: "matches", op: "eq", value: true },
      orderBy: [{ field: "day", direction: "asc" }],
      summaries: { count: {} },
    },
  },
};
test("board inputs qualify both the filtered selection and the indexed date profile", async () => {
  const f = await profileFixture(source, [
    { id: "A", content: "# Alpha\nBeta" },
    { id: "B", content: "# Beta" },
  ]);
  const trace = observeRelationPlans(f.engine.storage.statements);
  try {
    const validated = f.engine.validateDefinition(definition);
    expect<unknown>(validated).toEqual(definition);
    f.engine.setBundles([validated]);
    const select = async (needle: string, dates: Record<string, string>) => {
      const parameters = { needle, dates, dateViewer: { locale: "en", timeZone: "UTC" } };
      const prepared = await f.engine.prepare({ bundle: source.id, parameters });
      try {
        const { selection } = await f.engine.select({ binding: prepared.binding, plan: "all" });
        const page = await f.engine.project({ selection });
        expect((await f.engine.summarize({ selection, summary: "count" })).count).toBe(page.rows.length);
        return page.rows.map((row) => row.fields.logical);
      } finally {
        await prepared.close();
      }
    };
    const dates = { A: "2027-01-02", B: "2027-01-01" };
    expect(await select("", dates)).toEqual(["B", "A"]);
    expect(await select("", { ...dates, B: "2027-01-03" })).toEqual(["A", "B"]);
    expect(await select("bETA", dates)).toEqual(["B"]);
    expect(await select("alpha", dates)).toEqual(["A"]);
    const ordered = trace.found.filter(({ sql }) => sql.includes("ORDER BY") && sql.includes(" AS k0"));
    expect(ordered.length).toBeGreaterThan(0);
    for (const { details } of ordered) {
      expect(details.join(" ")).toMatch(/SEARCH rm_rows_\w+ USING (?:COVERING )?INDEX/);
      expect(details.join(" ")).not.toMatch(/TEMP B-TREE/);
    }
  } finally {
    trace.close();
    await f.close();
  }
});
test("expressions accept only declared, typed inputs and leave literals untouched", async () => {
  const f = await profileFixture(source, []);
  try {
    expect(() => f.engine.validateDefinition({ ...definition, inputs: source.inputs })).toThrow(/input/);
    f.engine.setBundles([f.engine.validateDefinition(definition)]);
    const invalid: JsonObject[] = [{ needle: 1, dates: {} }, { needle: "", dates: [] }, { needle: "" }];
    for (const parameters of invalid) {
      await expect(f.engine.prepare({ bundle: source.id, parameters })).rejects.toMatchObject({
        code: "model_input_invalid",
      });
    }
    const literal = {
      type: "object",
      derive: { kind: "expression", expression: { literal: { parameter: "not-declared" } } },
    };
    const tickets = definition.models.tickets;
    const extended = { ...definition, models: { tickets: { ...tickets, fields: { ...tickets.fields, literal } } } };
    expect<unknown>(f.engine.validateDefinition(extended)).toEqual(extended);
  } finally {
    await f.close();
  }
});
