# pst-db

The supported root export temporarily forwards to `pstdio-legacy-import`.
The API uses PGlite by default. To try the SQLite API on Bun 1.4.4, set
`PSTDIO_EXPERIMENTAL_SQLITE=1` and point `PSTDIO_HOME` at a new, empty
directory. Keep the database, storage and account paths at their defaults
inside that directory. The API refuses existing legacy data. Removing the
flag does not convert an experimental home back to PGlite. Use the original
home with the flag unset to return to the released runtime.

The pilot supports Records-backed extension text fields. Standalone file
projections and first-party extension migration are still in progress.
Use a disposable home and local test projects for qualification.

The isolated experimental core is available through `pst-db/sqlite`.

```ts
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
const connection = openSqliteDatabase({ home: "/temporary/empty-home", experimental: true });
const services = createSqliteCoreServices(connection.db);
services.projects.create({ name: "Example" });
connection.close();
```

Opening requires an explicit option or `PSTDIO_EXPERIMENTAL_SQLITE=1`. An existing
home without this core's marker, and every home containing `pstdio.db*`, is
refused. Reopening its own SQLite home is supported. Opening a home never starts conversion.

The root export `stageSqliteCore({ home, startedAt, release })` is an offline
qualification step. It holds the legacy lock and reads the private clone.
It stages the retained tables, submission receipts and device preferences in
`upgrade/staged/app.db`. Reuse the same start time and release to resume.
The importer checks the committed prefix again, compares each mapped column,
and reports counts and fingerprints. A source change resets the affected table
and the following tables in foreign-key order. An inconsistent staged row
stops conversion. No step promotes the staged database or changes the live
engine. Record conversion, external assets, secret migration and whole-home
verification must complete before a switch can be safe.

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

This is the Phase 3 core boundary in [ADR 0185](../../documentation/adrs/0185-local-data-on-sqlite.md).
The startup test exercises authenticated project creation and reopening through
the SQLite API. The broader API suite still uses legacy fixtures. Desktop
startup, memory and existing-home upgrades need separate qualification.

The API's offline `stageSqlitePreferences` step runs the core copy and reads
project preferences under the same legacy lock. Global and device values stay in
`app.db`. Team values become local-only `core/preference` items in the staged
project file. Personal project values require a verified account and go to its
private file. A resume verifies the account binding and every previously committed
item. Missing manifests, conflicting canonical addresses or changed owners stop
the import. This step never sets the converted marker or starts sync.
