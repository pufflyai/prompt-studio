import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createEnvironmentDBService } from "pst-db";
import { createSqliteEnvironmentAppService, openSqliteDatabase } from "pst-db/sqlite";
import { stageSqliteRecords } from "./preferences";

for (const existing of [true, false])
  test(`staging and opening a project use the same local device, existing identity=${existing}`, async () => {
    const home = await mkdtemp(join(tmpdir(), "upgrade-device-"));
    try {
      const legacy = await createDb({ path: join(home, "pstdio.db") });
      const deviceId = existing
        ? (await createEnvironmentDBService(legacy.db).get()).environmentId
        : crypto.randomUUID();
      try {
        await legacy.pglite.exec(
          "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
        );
      } finally {
        await legacy.close();
      }
      const input = { home, deviceId, projects: [], startedAt: 129, release: "0.53.0" };
      if (existing)
        await expect(stageSqliteRecords({ ...input, deviceId: "other" })).rejects.toThrow("device mismatch");
      await stageSqliteRecords(input);
      await expect(stageSqliteRecords({ ...input, deviceId: "other" })).rejects.toThrow("device mismatch");
      await stageSqliteRecords(input);
      const staged = join(home, "upgrade/staged");
      for (let i = 0; i < 2; i++) {
        const connection = openSqliteDatabase({ home: staged, experimental: true });
        try {
          expect(await createSqliteEnvironmentAppService(connection.db).get()).toEqual({ environmentId: deviceId });
        } finally {
          connection.close();
        }
      }
    } finally {
      await rm(home, { force: true, recursive: true });
    }
  }, 30000);
