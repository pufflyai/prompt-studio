import { afterEach, expect, test } from "bun:test";
import { inArray } from "drizzle-orm";
import { createDb } from "./connection.pglite";
import { DatabaseParameterLimitError } from "./query-parameter-limit";
import { projects } from "./schemas.pg";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test("a statement with too many parameters fails without hiding projects from later reads", async () => {
  const { db, pglite, close } = await createDb({ path: ":memory:" });
  cleanup.push(close);
  const now = new Date().toISOString();
  await db.insert(projects).values({ id: "kept", name: "Kept", shorthand: "K", created_at: now, updated_at: now });
  const ids = Array.from({ length: 40_000 }, (_, index) => `missing-${index}`);
  await expect(db.select().from(projects).where(inArray(projects.id, ids)).execute()).rejects.toMatchObject({
    cause: expect.any(DatabaseParameterLimitError),
  });
  await expect(
    db.transaction((tx) => tx.select().from(projects).where(inArray(projects.id, ids))),
  ).rejects.toMatchObject({
    cause: expect.any(DatabaseParameterLimitError),
  });
  const parts = ["select id from projects where id in (", ...ids.slice(1).map(() => ", "), ")"];
  const strings = Object.assign(parts, { raw: parts }) as TemplateStringsArray;
  await expect(pglite.sql(strings, ...ids)).rejects.toBeInstanceOf(DatabaseParameterLimitError);
  await expect(pglite.transaction((tx) => tx.sql(strings, ...ids))).rejects.toBeInstanceOf(DatabaseParameterLimitError);
  expect((await db.select().from(projects)).map((project) => project.id)).toEqual(["kept"]);
  expect(
    await db
      .select()
      .from(projects)
      .where(inArray(projects.id, ids.slice(0, 32_767))),
  ).toEqual([]);
  expect(await db.select().from(projects)).toHaveLength(1);
});
