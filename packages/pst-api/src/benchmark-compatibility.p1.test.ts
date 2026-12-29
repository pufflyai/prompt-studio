import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createLegacyDb } from "pst-db-migration/tools";
import { registerBenchmarkCounters } from "./benchmark-counters";
import type { RuntimeHost } from "./features/runtime/routes";
import { registerSqliteBenchmarkCounters } from "./sqlite-benchmark-counters";
import type { AppBindings } from "./types";

test("the frozen PostgreSQL diagnostic remains authenticated and cannot report false SQLite measurements", async () => {
  const saved = process.env.PSTDIO_BENCHMARK_COUNTERS;
  const host: RuntimeHost = {
    instanceId: "test",
    token: "fixture",
    origin: () => "http://localhost",
    ownerType: () => "desktop",
    promote: async () => {},
    announceShutdown: () => {},
    subscribe: () => () => {},
    shutdown: async () => {},
  };
  const path = "/runtime/benchmark-counters";
  const legacy = await createLegacyDb({ path: ":memory:" });
  try {
    delete process.env.PSTDIO_BENCHMARK_COUNTERS;
    const normal = new OpenAPIHono<AppBindings>();
    registerSqliteBenchmarkCounters(normal, host);
    expect((await normal.request(path)).status).toBe(404);
    process.env.PSTDIO_BENCHMARK_COUNTERS = "1";
    const pg = new OpenAPIHono<AppBindings>();
    const sqlite = new OpenAPIHono<AppBindings>();
    registerBenchmarkCounters(pg, legacy.db, host);
    registerSqliteBenchmarkCounters(sqlite, host);
    const authorization = "Bearer fixture";
    for (const app of [pg, sqlite]) {
      expect((await app.request(path)).status).toBe(401);
      expect((await app.request(path, { headers: { authorization, origin: "http://other" } })).status).toBe(403);
    }
    const reference = await pg.request(path, { headers: { authorization } });
    expect(reference.status).toBe(200);
    expect(Object.keys(await reference.json()).sort()).toEqual(["indexEntries", "sequentialRows", "writes"]);
    const unavailable = await sqlite.request(path, { headers: { authorization } });
    expect(unavailable.status).toBe(501);
    expect(await unavailable.json()).not.toHaveProperty("sequentialRows");
  } finally {
    if (saved === undefined) delete process.env.PSTDIO_BENCHMARK_COUNTERS;
    else process.env.PSTDIO_BENCHMARK_COUNTERS = saved;
    await legacy.close();
  }
}, 30000);
