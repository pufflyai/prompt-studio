import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { closeBeforeFatalExit } from "./fatal-close";
import { openLegacyAppDatabase } from "./open-legacy-app-database";

test("fatal close waits for a real opened provider statement after its close deadline", async () => {
  const connection = await openLegacyAppDatabase(":memory:");
  let completed = false;
  const statement = connection.db.execute(sql`select pg_sleep(0.08)`).finally(() => {
    completed = true;
  });
  try {
    await closeBeforeFatalExit(() => new Promise<void>(() => {}), 1);
    expect(completed).toBe(true);
  } finally {
    await statement;
    await connection.close();
  }
});
