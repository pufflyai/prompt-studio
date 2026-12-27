import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtemp, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { journals, seedReleasedCore } from "./released-core.fixture";
import { removeUpgradeHome } from "./remove-upgrade-home.fixture";
import { stageSqliteCore } from "./stage-core";

for (const journal of journals)
  test(`SQLite staging preserves core data from ${journal[0]} on reopen`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-released-core-"));
    try {
      const input = await seedReleasedCore(home, journal, 1000);
      const result = await stageSqliteCore(input);
      expect(result.counts.sessions).toBe(1000);
      const again = await stageSqliteCore(input);
      expect(again.writes).toBe(0);
      expect(again.fingerprints).toEqual(result.fingerprints);
      const staged = new Database(join(home, "upgrade/staged/app.db"), { readonly: true });
      try {
        expect(
          staged.query("SELECT COUNT(*) FROM sessions WHERE title='Test '||id AND project_id='p'").values(),
        ).toEqual([[1000]]);
      } finally {
        staged.close();
      }
      expect(await Bun.file(join(home, "app.db")).exists()).toBe(false);
    } finally {
      await removeUpgradeHome(home);
    }
  }, 30000);

test("a 100k upgrade resumes committed pages after repeated process death with the same fingerprints as a clean run", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-upgrade-kill-"));
  try {
    const input = await seedReleasedCore(home, journals[0], 100000);
    const clean = await stageSqliteCore(input);
    expect(clean.counts.sessions).toBe(100000);
    await rename(join(home, "upgrade"), join(home, "uninterrupted"));
    const restart = { home, release: input.release };
    const script = join(import.meta.dirname, "released-core.fixture.ts");
    for (const boundary of [25000, 50000, 75000]) {
      const child = Bun.spawn([process.execPath, script, home, String(boundary)], {
        stdout: "ignore",
        stderr: "pipe",
      });
      const errors = await new Response(child.stderr).text();
      await child.exited;
      expect(child.signalCode, errors).toBe("SIGKILL");
    }
    const pages: number[] = [];
    const resumed = await stageSqliteCore(restart, ({ table, copied }) => {
      if (table === "sessions") pages.push(copied);
    });
    expect(pages).toEqual(Array.from({ length: 25 }, (_, i) => 76000 + i * 1000));
    expect(resumed.counts).toEqual(clean.counts);
    expect(resumed.fingerprints).toEqual(clean.fingerprints);
    expect((await stageSqliteCore(restart)).writes).toBe(0);
  } finally {
    await removeUpgradeHome(home);
  }
}, 120000);

test("the verified SQLite switch retains the released inbox export after removing its working clone", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-released-inbox-"));
  try {
    const input = await seedReleasedCore(home, journals[4], 1);
    await stageSqliteCore(
      input,
      undefined,
      undefined,
      ({ sqlite }) => {
        sqlite.run("INSERT INTO meta(key,value) VALUES ('converted','true')");
      },
      () => {},
    );
    const archive = Bun.file(join(home, "pstdio.db-migration-exports", "notifications.jsonl"));
    expect(JSON.parse(await archive.text())).toMatchObject({ title: "Released inbox" });
  } finally {
    await removeUpgradeHome(home);
  }
}, 30000);
