import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createDb } from "../../installed.fixture";
import { createDb as openLegacy } from "../connection.pglite";
import { createTextLogOwnerFixture } from "../log-owner-upgrade.fixture";
import { engineFile, engineIdentity } from "../pglite-home-recovery";

test("the installed switch rejects an altered current journal before consuming admission evidence", async () => {
  const home = await mkdtemp(join(tmpdir(), "invalid-journal-"));
  const path = join(home, "pstdio.db");
  try {
    const legacy = await openLegacy({ path });
    try {
      const { rows } = await legacy.pglite.query(
        "UPDATE drizzle.__drizzle_migrations SET hash='invalid' WHERE id=1 RETURNING id",
      );
      expect(rows).toHaveLength(1);
    } finally {
      await legacy.close();
    }
    const proof = join(path, ".pstdio-startup-admission");
    await writeFile(proof, "preserved");
    await rejects(
      createDb({ path }).then((db) => db.close()),
      /migration history/,
    );
    expect((await stat(path)).isDirectory()).toBe(true);
    expect(existsSync(`${path}.before-sqlite`)).toBe(false);
    expect(await readFile(proof, "utf8")).toBe("preserved");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an interrupted baseline switch may still have the released journal under a current marker", async () => {
  const home = await mkdtemp(join(tmpdir(), "released-journal-"));
  try {
    const old = await createTextLogOwnerFixture(home);
    try {
      await old.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES('p','saved','P',now(),now())",
      );
    } finally {
      await old.close();
    }
    await writeFile(join(old.path, engineFile), JSON.stringify(engineIdentity));
    const migrated = await createDb({ path: old.path });
    try {
      expect(await migrated.db.all(sql`SELECT name FROM projects`)).toEqual([{ name: "saved" }]);
    } finally {
      await migrated.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
