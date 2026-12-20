import { rename } from "node:fs/promises";
import { join } from "node:path";
import { createTextLogOwnerFixture } from "pstdio-legacy-import/test-fixtures";

import { stageSqliteCore } from "./stage-core";

// The final generated migration in each distinct journal shipped through 0.53.
export const journals = [
  ["0.46.0", "0.46", 2],
  ["0.47.0", "0.46", 4],
  ["0.48.0", "0.46", 9],
  ["0.49.0–0.51.0", "0.49", 1],
  ["0.52.0–0.53.0", "0.49", 4],
] as const;
export const seedReleasedCore = async (home: string, journal: (typeof journals)[number], count: number) => {
  const source = await createTextLogOwnerFixture(home, journal[2], journal[1]);
  try {
    await source.pglite.exec(`
   INSERT INTO projects(id,name,shorthand,created_at,updated_at)
   VALUES ('p','Records','PS',now(),now())`);
    await source.pglite.query(
      `INSERT INTO notifications(id,project_id,source,origin,title,kind,created_at,updated_at)
   SELECT n::text,'p','fixture','local','Test '||n,'info','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'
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
  const [home, startedAt, stop] = process.argv.slice(2);
  const boundary = Number(stop);
  let expected = boundary - 25000;
  await stageSqliteCore({ home, startedAt: Number(startedAt), release: "0.53.0" }, ({ table, copied }) => {
    if (table !== "notifications") return;
    expected += 1000;
    if (copied !== expected) throw new Error(`Expected page through ${expected}, got ${copied}`);
    if (copied === boundary) process.kill(process.pid, "SIGKILL");
  });
}
