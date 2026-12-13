import { expect, spyOn, test } from "bun:test";
import { compareLocaleQueryText, formatViewDate } from "pstdio-sync-contracts";
import type { JsonObject } from "../core/types";
import { dateProfileDefinition, localeProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";
import { ModelStatements } from "./statements";
import { ModelValueIO } from "./value-file-io";

interface Observation {
  shape: string;
  sql: string;
  bindings: unknown[];
  details: string[];
}
const tracePlans = () => {
  const observations: Observation[] = [];
  let shape = "prepare";
  const original = ModelStatements.prototype.explain;
  const trace = spyOn(ModelStatements.prototype, "explain").mockImplementation(function (
    this: ModelStatements,
    sql,
    bindings,
  ) {
    const result = original.call(this, sql, bindings);
    observations.push({ shape, sql, bindings: [...bindings], details: result.map((row) => row.detail) });
    return result;
  });
  return {
    observations,
    shape(value: string) {
      shape = value;
    },
    close() {
      trace.mockRestore();
      console.log(JSON.stringify({ actualProfileExplain: observations }));
    },
  };
};

const checkPlans = (observations: Observation[]) => {
  expect(observations.length).toBeGreaterThan(0);
  for (const observation of observations) {
    expect(
      observation.details.some((detail) =>
        /(?:SCAN|SEARCH) rm_rows_[a-f0-9]+ USING (?:COVERING )?(?:INDEX|PRIMARY KEY)/.test(detail),
      ),
    ).toBe(true);
    expect(observation.details.join("\n")).not.toContain("USE TEMP B-TREE");
  }
};

test("locale first, cursor, offset, empty, count and digest reads use their actual indexed profile shapes", async () => {
  const rows: (JsonObject & { id: string; position: string; archived: boolean; title?: string | null })[] = [
    { id: "ten", title: "Ticket10", position: "a", archived: false },
    { id: "two-b", title: "Tícket2", position: "b", archived: false },
    { id: "two-a", title: "Ticket2", position: "a", archived: false },
    { id: "one", title: "Ticket1", position: "c", archived: false },
    { id: "null", title: null, position: "d", archived: false },
    { id: "missing", position: "e", archived: false },
    { id: "archived", title: "Ticket0", position: "f", archived: true },
  ];
  const f = await profileFixture(localeProfileDefinition(), rows, { viewerLocale: "en" });
  const trace = tracePlans();
  try {
    const prepared = await f.prepare();
    for (const [plan, direction] of [
      ["all", 1],
      ["descending", -1],
    ] as const) {
      trace.shape(`${plan}:first`);
      const selected = await f.engine.select({ binding: prepared.binding, plan });
      const expected = rows
        .map((row, i) => ({ ...row, i }))
        .filter((row) => !row.archived)
        .sort((a, b) => {
          const left = typeof a.title === "string",
            right = typeof b.title === "string";
          if (left !== right) return Number(right) - Number(left);
          const compared =
            left && right ? compareLocaleQueryText(String(a.title), String(b.title), "en", true) * direction : 0;
          if (compared) return compared;
          if (String(a.position) < String(b.position)) return -1;
          return String(a.position) > String(b.position) ? 1 : a.i - b.i;
        })
        .map((row) => row.id);
      const found: unknown[] = [];
      let after: string | undefined;
      do {
        trace.shape(`${plan}:${after ? "cursor" : "first"}`);
        const page = await f.engine.project({
          selection: selected.selection,
          fields: ["logical", "title"],
          limit: 2,
          ...(after ? { after } : {}),
        });
        found.push(...page.rows.map((row) => row.fields.logical));
        after = page.after;
      } while (after);
      expect(found).toEqual(expected);
      trace.shape(`${plan}:offset`);
      expect(
        (await f.engine.project({ selection: selected.selection, fields: ["logical"], offset: 3, limit: 2 })).rows.map(
          (row) => row.fields.logical,
        ),
      ).toEqual(expected.slice(3, 5));
      let reads = 0;
      const read = ModelValueIO.prototype.read;
      const observer = spyOn(ModelValueIO.prototype, "read").mockImplementation(function (this: ModelValueIO, ref) {
        reads++;
        return read.call(this, ref);
      });
      try {
        trace.shape(`${plan}:selected-files`);
        const page = await f.engine.project({ selection: selected.selection, fields: ["logical", "title"], limit: 2 });
        expect(reads).toBe(page.rows.filter((row) => typeof row.fields.title === "string").length);
        trace.shape(`${plan}:zero`);
        expect(
          (await f.engine.project({ selection: selected.selection, fields: ["logical", "title"], limit: 0 })).rows,
        ).toEqual([]);
      } finally {
        observer.mockRestore();
      }
      trace.shape(`${plan}:count`);
      expect((await f.engine.summarize({ selection: selected.selection, summary: "count" })).count).toBe(
        expected.length,
      );
      trace.shape(`${plan}:digest`);
      expect((await f.engine.summarize({ selection: selected.selection, summary: "digest" })).fingerprint).toMatch(
        /^[a-f0-9]{64}$/,
      );
    }
    checkPlans(trace.observations);
    await prepared.close();
  } finally {
    trace.close();
    await f.close();
  }
});

test("numeric day ranges, timestamp windows and numeric summaries seek their actual date-profile indexes", async () => {
  const definition = dateProfileDefinition();
  definition.plans = {
    ...definition.plans,
    range: { ...definition.plans.range, orderBy: [{ field: "day", direction: "asc" }] },
    instant: {
      ...definition.plans.all,
      fields: ["logical", "instant"],
      orderBy: [{ field: "instant", direction: "desc" }],
    },
  };
  const dates = ["2026-03-07", "2026-03-08", "2026-03-09T01:00:00Z", "2026-03-10", "invalid date"];
  const viewer = { locale: "en-GB", timeZone: "America/New_York" };
  const f = await profileFixture(
    definition,
    dates.map((createdAt, i) => ({ id: String(i), position: String(i), createdAt })),
    { dateViewer: viewer },
  );
  const trace = tracePlans();
  try {
    const prepared = await f.prepare();
    trace.shape("date:range");
    const range = await f.engine.select({ binding: prepared.binding, plan: "range", args: { from: 20260308 } });
    const rangedIds: unknown[] = [];
    let rangeAfter: string | undefined;
    do {
      trace.shape(rangeAfter ? "date:range-cursor" : "date:range");
      const page = await f.engine.project({
        selection: range.selection,
        limit: 1,
        ...(rangeAfter ? { after: rangeAfter } : {}),
      });
      rangedIds.push(...page.rows.map((row) => row.fields.logical));
      rangeAfter = page.after;
    } while (rangeAfter);
    expect(rangedIds).toEqual(["1", "2", "3"]);
    trace.shape("date:range-offset");
    expect((await f.engine.project({ selection: range.selection, offset: 2, limit: 1 })).rows[0]?.fields.logical).toBe(
      "3",
    );
    trace.shape("date:timestamp");
    const instant = await f.engine.select({ binding: prepared.binding, plan: "instant" });
    expect(
      (await f.engine.project({ selection: instant.selection, fields: ["logical"], limit: 2 })).rows.map(
        (row) => row.fields.logical,
      ),
    ).toEqual(["3", "2"]);
    trace.shape("date:summary");
    const all = await f.engine.select({ binding: prepared.binding, plan: "all" });
    expect((await f.engine.summarize({ selection: all.selection, summary: "total" })).metrics.first).toBe(
      Number(formatViewDate(dates[0], { ...viewer, part: "timestamp" })),
    );
    checkPlans(trace.observations);
    const ranged = trace.observations.filter((row) => row.shape === "date:range");
    expect(ranged.some((row) => row.details.some((detail) => /SEARCH .*USING .*INDEX.*[<>]/.test(detail)))).toBe(true);
    await prepared.close();
  } finally {
    trace.close();
    await f.close();
  }
});

test("indexed numeric ranges preserve zero, negative and nullish semantics under negation", async () => {
  const positive = {
    model: "tickets",
    fields: ["logical"],
    where: { field: "points", op: "gte", value: 0 },
    orderBy: [{ field: "points", direction: "asc" }],
  } as const;
  const f = await profileFixture(
    {
      id: "numeric-range",
      version: 1,
      models: {
        tickets: {
          kinds: ["planner/ticket"],
          fields: {
            logical: { type: "string", role: "key", path: ["id"] },
            points: { type: "number", path: ["points"] },
          },
        },
      },
      plans: { all: positive, negated: { ...positive, where: { not: positive.where } } },
    },
    [
      { id: "negative", points: -1 },
      { id: "zero", points: 0 },
      { id: "positive", points: 1 },
      { id: "null", points: null },
      { id: "missing" },
    ],
  );
  try {
    const prepared = await f.prepare();
    const selected = await f.engine.select({ binding: prepared.binding, plan: "all" });
    expect((await f.engine.project({ selection: selected.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "zero",
      "positive",
    ]);
    const negated = await f.engine.select({ binding: prepared.binding, plan: "negated" });
    expect((await f.engine.project({ selection: negated.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "negative",
      "null",
      "missing",
    ]);
    await prepared.close();
  } finally {
    await f.close();
  }
});
