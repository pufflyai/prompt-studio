import { rename } from "node:fs/promises";
import { join } from "node:path";
import { createTextLogOwnerFixture, journals } from "pstdio-legacy-import/test-fixtures";
import { stageSqliteCore } from "./stage-core";
import { interruptAtCheckpoint } from "./upgrade-interruption.fixture";

export { journals };
export const seedReleasedCore = async (home: string, journal: (typeof journals)[number], count: number) => {
  const source = await createTextLogOwnerFixture(home, journal[2], journal[1]);
  try {
    await source.pglite.exec(`
   INSERT INTO projects(id,name,shorthand,created_at,updated_at)
   VALUES ('p','Records','PS',now(),now())`);
    await source.pglite.exec(`
   INSERT INTO notifications(id,project_id,source,origin,title,kind,created_at,updated_at)
   VALUES ('n','p','fixture','local','Released inbox','info','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z')`);
    await source.pglite.query(
      `INSERT INTO sessions(id,project_id,title,created_at,updated_at)
   SELECT n::text,'p','Test '||n,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'
   FROM generate_series(1,$1::integer) n`,
      [count],
    );
  } finally {
    await source.close();
  }
  await rename(source.path, join(home, "pstdio.db"));
  return { home, startedAt: 91, release: "0.53.0" };
};

// Each child must start on the first uncommitted page, then die after 25 more pages.
if (import.meta.main) {
  const [home, stop] = process.argv.slice(2);
  const boundary = Number(stop);
  let expected = boundary - 25000;
  await stageSqliteCore({ home, release: "0.53.0" }, ({ table, copied }) => {
    if (table !== "sessions") return;
    expected += 1000;
    if (copied !== expected) throw new Error(`Expected page through ${expected}, got ${copied}`);
    if (copied === boundary) interruptAtCheckpoint(boundary);
  });
}
