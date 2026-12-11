# pstdio-db

The supported root export temporarily forwards to `pstdio-legacy-import`.
Existing homes continue using that runtime. The full API refuses
`PSTDIO_EXPERIMENTAL_SQLITE=1` until the Phase 4 records and core-kind services
replace its legacy table callers.

`pstdio-db/sqlite` exposes the isolated experimental core:

```ts
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
const connection = openSqliteDatabase({ home: "/temporary/empty-home", experimental: true });
const services = createSqliteCoreServices(connection.db);
services.projects.create({ name: "Example" });
connection.close();
```

Opening requires an explicit option or `PSTDIO_EXPERIMENTAL_SQLITE=1`. An existing
home without this core's marker, and every home containing `pstdio.db*`, is
refused. Reopening its own SQLite home is supported. There is no conversion or
fallback from an existing database.

The generated baseline has the ten retained core tables and `projections`,
`device_preferences`, `schedule_cursors`, and `meta`. It also includes the
device-local `session_submissions` admission receipts added on `main` after
the fourteen-table Phase 0 inventory, bringing the core to fifteen tables.
These retain session submission identity, not prompts or transcript bytes,
and leave with their project. It contains no records,
activity, automation run history, or binary payload columns. SQLite services use
synchronous prepared statements, immediate transactions, WAL, full durability,
foreign keys, and an OS-backed lifetime writer lock. The new service interface
has no compatibility promise for the old record-dependent service factories.

Generate the baseline with `bun run db:generate --name baseline`. Migrations stay
under `drizzle/`, the repository's existing generated-migration exception. The
credential unique expression uses `CASE` with the same null-to-empty mapping as
`coalesce(project_id, '')`; drizzle-kit 0.31.9 splits commas inside SQLite index
expressions, so this equivalent schema expression keeps generation valid.

This is the Phase 3 core boundary in [ADR 0177](../../documentation/adrs/0177-local-data-on-sqlite.md).
Existing API P0/P1 tests remain legacy tests. SQLite core tests do not establish
full app, desktop startup, memory, or existing-home upgrade qualification.
