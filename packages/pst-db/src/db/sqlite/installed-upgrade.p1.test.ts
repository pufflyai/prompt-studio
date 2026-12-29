import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { acquirePgliteLock } from "../pglite-lock";
import { retry, seed } from "./closed-switch.fixture";
import { createDb } from "./remote";

test("the installed worker upgrades once under the home lock and preserves pending edits and later writes", async () => {
  const root = mkdtempSync(join(tmpdir(), "installed-upgrade-"));
  const path = join(root, "pstdio.db");
  try {
    await seed(path);
    const release = acquirePgliteLock(path);
    try {
      await rejects(createDb({ path }), /in use/);
    } finally {
      release();
    }
    const first = await createDb({ path });
    try {
      expect(statSync(path).isFile()).toBe(true);
      expect(statSync(path + ".before-sqlite").isDirectory()).toBe(true);
      await retry(first.db);
      await first.db.execute(sql`UPDATE projects SET name='After' WHERE id='p'`);
    } finally {
      await first.close();
    }
    const second = await createDb({ path });
    try {
      expect((await second.db.execute(sql`SELECT name FROM projects`)).rows).toEqual([{ name: "After" }]);
    } finally {
      await second.close();
    }
    renameSync(path, path + ".missing");
    await rejects(createDb({ path }), /recovery|missing/);
    expect(existsSync(path)).toBe(false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}, 60000);

test("an unrelated directory or malformed marker cannot be retired as an old release", async () => {
  const root = mkdtempSync(join(tmpdir(), "invalid-upgrade-"));
  const path = join(root, "pstdio.db");
  try {
    mkdirSync(path);
    writeFileSync(join(path, "important"), "keep");
    await rejects(createDb({ path }));
    writeFileSync(join(path, ".pstdio-engine.json"), "{");
    await rejects(createDb({ path }));
    expect(await Bun.file(join(path, "important")).text()).toBe("keep");
    expect(existsSync(join(root, "backups"))).toBe(false);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("an interrupted switch verifies the pending file before resuming, never starting empty", async () => {
  const root = mkdtempSync(join(tmpdir(), "resume-upgrade-"));
  const path = join(root, "pstdio.db");
  const staged = join(path + ".before-sqlite", "candidate");
  try {
    await seed(path);
    const { upgradeInstalled } = await import("./installed-upgrade");
    const release = acquirePgliteLock(path);
    try {
      await upgradeInstalled(path, {});
      // Reconstruct the durable state between the two renames, before WAL is enabled.
      renameSync(path, staged);
    } finally {
      release();
    }
    const bytes = await Bun.file(staged).bytes();
    writeFileSync(staged, bytes.subarray(0, bytes.length - 1));
    await rejects(createDb({ path }), /Invalid migration recovery/);
    expect(existsSync(path)).toBe(false);
    writeFileSync(staged, bytes);
    const resumed = await createDb({ path });
    try {
      await retry(resumed.db);
      expect(
        (await resumed.db.execute(sql`SELECT shorthand FROM resource_numbers WHERE resource_id='r'`)).rows,
      ).toEqual([{ shorthand: "P-42" }]);
    } finally {
      await resumed.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
