import { expect, test } from "bun:test";
import { dateProfileDefinition } from "./profile-definitions.fixture";
import { profileFixture } from "./profiles.fixture";

test("different declared date-range bounds reuse one physical recipe layout and keep distinct results", async () => {
  const definition = dateProfileDefinition();
  definition.plans = {
    ...definition.plans,
    range: { ...definition.plans.range, orderBy: [{ field: "day", direction: "asc" }] },
  };
  const f = await profileFixture(
    definition,
    ["2026-03-07", "2026-03-08", "2026-03-09"].map((createdAt, i) => ({
      id: String(i),
      createdAt,
      position: String(i),
    })),
    {
      dateViewer: { locale: "en-GB", timeZone: "UTC" },
    },
  );
  try {
    const prepared = await f.prepare();
    const size = () => f.store.idx.db.query<{ n: number }, []>("SELECT count(*) AS n FROM rm_profile_models").get()!.n;
    const first = await f.engine.select({ binding: prepared.binding, plan: "range", args: { from: 20260308 } });
    expect((await f.engine.project({ selection: first.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "1",
      "2",
    ]);
    const profiles = size();
    const second = await f.engine.select({ binding: prepared.binding, plan: "range", args: { from: 20260309 } });
    expect((await f.engine.project({ selection: second.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "2",
    ]);
    expect(size()).toBe(profiles);
    expect((await f.engine.project({ selection: first.selection })).rows.map((row) => row.fields.logical)).toEqual([
      "1",
      "2",
    ]);
    await prepared.close();
  } finally {
    await f.close();
  }
});
