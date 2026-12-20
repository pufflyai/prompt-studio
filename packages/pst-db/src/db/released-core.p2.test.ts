import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { journals, seedReleasedCore } from "./released-core.fixture";
import { stageSqliteCore } from "./stage-core";

for (const journal of journals)
  test(`SQLite staging preserves core data from ${journal[0]} on reopen`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-released-core-"));
    try {
      const input = await seedReleasedCore(home, journal, 1000);
      const result = await stageSqliteCore(input);
      expect(result.counts.notifications).toBe(1000);
      const again = await stageSqliteCore(input);
      expect(again.writes).toBe(0);
      expect(again.fingerprints).toEqual(result.fingerprints);
      const staged = new Database(join(home, "upgrade/staged/app.db"), { readonly: true });
      try {
        expect(
          staged.query("SELECT COUNT(*) FROM notifications WHERE title='Test '||id AND project_id='p'").values(),
        ).toEqual([[1000]]);
      } finally {
        staged.close();
      }
      expect(await Bun.file(join(home, "app.db")).exists()).toBe(false);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 30000);

test("a 100k upgrade resumes committed pages after repeated process death with the same fingerprints as a clean run", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-upgrade-kill-"));
  try {
    const input = await seedReleasedCore(home, journals[0], 100000);
    const clean = await stageSqliteCore(input);
    expect(clean.counts.notifications).toBe(100000);
    await rename(join(home, "upgrade"), join(home, "uninterrupted"));
    const restart = { ...input, startedAt: 92 };
    const script = join(import.meta.dirname, "released-core.fixture.ts");
    for (const boundary of [25000, 50000, 75000]) {
      const child = Bun.spawn([process.execPath, script, home, String(restart.startedAt), String(boundary)], {
        stdout: "ignore",
        stderr: "pipe",
      });
      const errors = await new Response(child.stderr).text();
      await child.exited;
      expect(child.signalCode, errors).toBe("SIGKILL");
    }
    const pages: number[] = [];
    const resumed = await stageSqliteCore(restart, ({ table, copied }) => {
      if (table === "notifications") pages.push(copied);
    });
    expect(pages).toEqual(Array.from({ length: 25 }, (_, i) => 76000 + i * 1000));
    expect(resumed.counts).toEqual(clean.counts);
    expect(resumed.fingerprints).toEqual(clean.fingerprints);
    expect((await stageSqliteCore(restart)).writes).toBe(0);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 120000);
