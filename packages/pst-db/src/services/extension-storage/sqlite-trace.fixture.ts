import type { DbClient } from "../../db/client";
import { client, sqliteRead } from "../../db/sqlite/driver";
import { execute, type Request } from "../../db/sqlite/requests";

// Observe the bound statement and actual result size on the same connection used by the fixture.
export const traceQueries = (db: DbClient, observe: (sql: string, params: unknown[], rows: number) => void) =>
  sqliteRead(
    db,
    (local) =>
      client({
        local,
        async send<T extends Request>(request: T) {
          const result = await execute(local, request);
          if ("params" in request) observe(request.sql, request.params, Array.isArray(result) ? result.length : 0);
          return result;
        },
      }).db,
  );
