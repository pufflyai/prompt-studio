import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { sessions } from "../db/schemas.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createLocalSessionQuery } from "./session-query";
import { createSqliteSessionLocalService } from "./sessions-local";

test("session pages search literal Unicode text before stable keyset pagination and isolate projects", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    for (const id of ["p", "q"]) local.projects.create({ id, name: id });
    const service = createSqliteSessionLocalService(connection.db);
    for (const [id, title, project] of [
      ["a", "Ä Review 100%_ WORK", "p"],
      ["b", "ä Fix 100%_ work", "p"],
      ["c", "Unrelated", "p"],
      ["foreign", "ä other", "q"],
    ]) {
      await service.create({ id, title, project_id: project, agent: "test" });
      connection.db
        .update(sessions)
        .set({ created_at: "2026-10-01T00:00:00.000Z", updated_at: "2026-10-01T00:00:00.000Z" })
        .where(eq(sessions.id, id))
        .run();
    }
    const query = createLocalSessionQuery(connection.db);
    const first = await query("p", { search: "Ä", limit: 1 });
    expect(first.rows.map(({ id }) => id)).toEqual(["b"]);
    const next = await query("p", { search: "ä", limit: 1, cursor: first.nextCursor! });
    expect(next.rows.map(({ id }) => id)).toEqual(["a"]);
    expect(next.nextCursor).toBeNull();
    expect((await query("p", { search: "100%_ work" })).rows).toHaveLength(2);
    expect((await query("q", { cursor: first.nextCursor! })).rows.map(({ id }) => id)).toEqual(["foreign"]);
    await service.archive("a");
    expect((await query("p", { search: "ä", cursor: first.nextCursor! })).rows).toEqual([]);
    expect(
      (await query("p", { search: "ä", includeArchived: true, cursor: first.nextCursor! })).rows.map(({ id }) => id),
    ).toEqual(["a"]);
  } finally {
    connection.close();
  }
});
