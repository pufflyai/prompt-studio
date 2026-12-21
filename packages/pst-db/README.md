# pst-db

The supported root export temporarily forwards to `pstdio-legacy-import`.
The API uses PGlite by default. To try the SQLite API on Bun 1.4.4, set
`PSTDIO_EXPERIMENTAL_SQLITE=1` and point `PSTDIO_HOME` at a new, empty
directory. Keep the database, storage and account paths at their defaults
inside that directory. The API refuses existing legacy data. Removing the
flag does not convert an experimental home back to PGlite. Use the original
home with the flag unset to return to the released runtime.

The pilot supports declared collaborative text fields and projects editor
changes into extension files and mounted documents. Pair the pilot host with
the matching extension builds. Released extensions may use the older API.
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
home without this core's marker or with a live PGlite database is refused.
Opening a home never starts conversion. The opted-in API can finish a
previously committed switch before opening SQLite.

The root export `stageSqliteCore({ home, release })` is an offline
qualification step. It holds the legacy lock and reads the private clone.
It stages the retained tables, submission receipts and device preferences in
`upgrade/staged/app.db`. Before cloning, it saves the canonical home, release
and start time in `upgrade/start.json` under the same lock. Restart with the
same home and release to reuse the original backup. A supplied `startedAt`
must match. A damaged identity or an existing plan without its identity stops
the import. This file belongs to the staging directory and moves out with
that directory on rollback.

The importer checks the committed prefix again, compares each mapped column,
and reports counts and fingerprints. A source change resets the affected table
and the following tables in foreign-key order. An inconsistent staged row
stops conversion. Core staging alone cannot promote the database.

### Switching a verified home

Only the internal `convertSqliteHome` coordinator initiates a switch. It is
exercised on disposable homes. The released startup path does not call it.
It verifies the complete table inventory, record spaces, file credentials
and core integrity under the original lock. Joined projects must have
matching relay inputs. An offline project retains its local orderer.

For an extension replacement, the caller supplies the exact installed
source path and a prepared Records revision in `extensionUpgrades`. The
coordinator inspects that immutable revision before opening the database.
It matches the target and owner against the staged installation registry
and selects the source attached to each project. An enabled source takes
precedence over a disabled predecessor. Duplicate, mismatched, missing or
ambiguous replacements for a selected owner stop the switch. Database paths
never supply code to load. Rehearsals with explicit `declarations` must keep
them separate from prepared upgrades.

After verification the coordinator closes the clone and staged databases.
It writes restore instructions under `backups/sqlite-upgrade-<time>/` and
commits a checksummed manifest in `pstdio.db.lock/sqlite-upgrade.json`.
Older hosts refuse an extra file in that lock directory. A restart before
this commit can reopen PGlite. Afterward the opted-in API verifies the
original and converted files against the manifest and finishes interrupted
moves. It retains the original database and sidecars in the backup, removes
the working clone, writes the SQLite engine identity and installs the
SQLite home marker last. The legacy lock inode and downgrade guard stay
in place. Archived migration exports remain in the home.

The packaged test in `packages/e2e/src/packaged/packaged-sqlite.p1.test.ts`
creates a disposable PGlite project and writes an extension setting. It
kills the offline importer after installing the core database. The compiled
SQLite host finishes the switch, reopens the same project and device, and
upgrades the extension through a local registry. Commands read and update
the setting across two starts. This covers an offline project. The importer
runs as a separate test process and the released host still cannot initiate
a conversion.

The credential check reads the original files without removing them.
On the first signed startup the connection service moves each referenced
secret only after a successful keychain readback. The database backup
contains references. Keep the original storage directory with the home.

The qualification tests use the five distinct SQL journals shipped from
0.46.0 through 0.53.0. On Bun 1.4.4 on macOS ARM64, staging 100,000
synthetic notifications took 3.0–3.8 seconds across those journals.
A second verification wrote no rows. The 0.46.0 test also kills the process
at 25,000, 50,000 and 75,000 rows and compares the resumed fingerprints
with an uninterrupted conversion. These measurements cover core staging
only. Old recovery points remain available in the original PGlite home.
Relay preparation checks the compressed snapshot lengths and SHA-256 hashes
on the private copy.

The API also tests project records from each journal. The 0.46 fixture
uses a Yjs document per invoice. For complete local 0.46 projections the
clone can skip writing temporary resource files that the next step would
immediately delete. It keeps the original database and captures the
unchanged document archive before checking eligibility. The 0.47 and
0.48 fixtures pair projections with ordered record bodies. The existing
0.48 local reset expires settled deletion markers while moving to 0.49.
Subsequent SQLite conversion preserves all remaining tombstones. An
unreadable pending edit stops conversion before the old recovery path can
isolate the affected owner in the disposable working directory.

In local Bun 1.4.4 runs on macOS ARM64, 100,000 synthetic invoices took
about 88 seconds from 0.46, 63 seconds from 0.47, 18 seconds from 0.48,
11 seconds from the 0.49–0.51 schema and 13 seconds from the 0.52–0.53
schema. The 0.46 case took 176 seconds before skipping temporary files.
These are single offline runs from clone through the final home switch.
They exclude seeding and the separate validation of every reopened row.
They do not measure desktop responsiveness or customer data.

The API's mixed upgrade tests use the current PGlite schema and 1,000,
10,000 and 100,000 invoice records, with one percent deleted. They include
pending edits, linked and numbered tasks, a saved view, a preference,
a queued automation, private session history and a transcript, a project
skill and a standalone text document. The test verifies a 6,300-byte
synthetic credential with an in-memory keychain provider. It does not
exercise an OS keychain. At 100,000 rows three forced process exits test
the committed page cursor. The test compares project and private row
hashes and pending saves against an uninterrupted run, then checks that
repeating the import copies no pages and writes no core rows. Temporary
link and number indexes use a separate read-only connection so their
inserts do not inflate the durable write count.

### Rollback after conversion

Only an app marked `converted` starts the temporary rollback log. Fresh
SQLite homes and offline staging skip it. The app writes local record saves to
`upgrade/since-upgrade.jsonl` for 30 days or until the device's rollback
notice is dismissed. It uses immediate commits during this period. A pending
file holds the edit until SQLite commits its checksum and the log append is
flushed. On restart a matching checksum finishes an interrupted append.
Reading the notice leaves the log intact. Dismissing it deletes the log.
The log contains potentially private edits across projects, including text
updates. Keep it local. It can assist manual recovery of record edits.
It cannot replay sessions, notifications or other app database changes.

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

## Local qualification measurements

Two local samples compared providers in the same packaged CLI on macOS
arm64 with Bun 1.4.4. Each sample used five pairs of fresh homes, alternating
launch order. The PGlite host used the last compatible releases of Sessions
and Onboarding. The SQLite pilot used the checkout versions. The harness
checked that Home, Session Browser, Onboarding and Skills appeared in the
project's UI metadata, then stopped the host and reopened the same project.
The second sample also checked for extension errors on every load. All
twenty loads passed that check.

Each column gives the median for one provider and build. Compare providers
within a build. Machine load varied between samples.

| Measurement | PGlite `987b2e7726` | SQLite `987b2e7726` | PGlite `40daa106e2` | SQLite `40daa106e2` |
| --- | ---: | ---: | ---: | ---: |
| Launch to first authenticated project list | 255 ms | 88 ms | 405 ms | 130 ms |
| Create request alone | 831 ms | 864 ms | 1,252 ms | 1,320 ms |
| Launch through first project and extension metadata | 1,094 ms | 966 ms | 1,585 ms | 1,455 ms |
| Process tree RSS two seconds later | 890 MiB | 564 MiB | 694 MiB | 373 MiB |
| Relaunch to project list | 195 ms | 96 ms | 429 ms | 125 ms |
| Relaunch through extension metadata | 234 ms | 129 ms | 569 ms | 174 ms |
| Process tree RSS two seconds after reopening | 656 MiB | 432 MiB | 481 MiB | 429 MiB |

The create request overlapped background startup work. Its median rose by
33 ms in the first sample and 68 ms in the second. Total launch time through
the first project's metadata fell by 127 ms and 130 ms respectively. In
the second sample SQLite reached that point sooner in four pairs out of
five. One PGlite launch took 5.9 seconds. These small samples exclude
desktop rendering, Planner and existing-home conversion. A desktop run and
a representative pre-existing home are still needed for release qualification.

The temporary rollback log adds a synchronous file flush to local saves on
converted homes. In three pairs of 200 standalone small record saves after
20 warm-ups, median save time was 0.11–0.13 ms without the log and
0.31–0.32 ms with it. Fresh homes skip this work. The probe excluded
large text edits and network traffic.

A separate synthetic read probe at `2975be7aff` used 100,000 rows of highly
repetitive structured data. Across 200 indexed windows of 50 rows, the median
was 0.174 ms in the SQLite store and 1.160 ms with indexed PGlite SQL. The
corresponding database sizes were 835 MB and 147 MB. The data compresses well
and the probe does not estimate the footprint of a workspace with file-backed
text. Measure disk use on a representative home before switching providers.
