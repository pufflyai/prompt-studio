import type { OpenAPIHono } from "@hono/zod-openapi";
import type { RuntimeHost } from "./features/runtime/routes";
import { isRuntimeBearerAuthorized, isRuntimeOriginAllowed } from "./features/runtime/runtime-auth";
import type { AppBindings } from "./types";

/** Passive native counters for the frozen workloads. Never enabled in a normal product home. */
export const registerSqliteBenchmarkCounters = (app: OpenAPIHono<AppBindings>, host?: RuntimeHost) => {
  if (!host || process.env.PSTDIO_BENCHMARK_COUNTERS !== "1") return;
  app.get("/runtime/benchmark-counters", (c) => {
    const security = { token: host.token, origin: host.origin };
    if (!isRuntimeOriginAllowed(c.req.raw, security)) return c.json({ error: "Forbidden" }, 403);
    if (!isRuntimeBearerAuthorized(c.req.raw, security)) return c.json({ error: "Unauthorized" }, 401);
    // Keep the frozen workload fail-closed. SQLite total_changes and
    // data_version cannot report PostgreSQL per-table scan counts.
    c.header("cache-control", "no-store");
    return c.json({ error: "SQLite cannot supply the frozen records scan and index counters." }, 501);
  });
};
