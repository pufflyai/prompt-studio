# pstdio-legacy-import

Temporary owner of the supported PGlite runtime, PostgreSQL schemas, services,
assets, and released upgrade chain. `pst-db` forwards its existing root and
`test-fixtures` exports here until the records/core-kind transition exists.
The dependency points from `pst-db` to this package, never back.

The supported runtime still opens existing homes in PGlite. Phase 5 can clone
a locked home, run the released upgrades on that clone and inventory its tables
and owners. [Core staging](../pst-db/README.md) checkpoints batches of up to
1,000 rows in a separate SQLite database and preserves retired queue positions.
These steps leave the original in place. The full app still requires legacy
services and cannot safely switch to SQLite yet.
See [ADR 0185](../../documentation/adrs/0185-local-data-on-sqlite.md).

The staged upgrade writes private `automation-runs.jsonl` and
`activity-events.jsonl` files in its backup directory. The first file contains
the original automation rows followed by schedule occurrences with their
project and timeline. Resume verifies the bytes before accepting either file.
Treat the backup as private because command inputs and results can contain
user data. The importer keeps one cursor per schedule in SQLite and returns
the counts of queued and running commands per project for the host startup log.
Staging never dispatches commands. During the switch, the importer retains
the private inbox archive at `pstdio.db-migration-exports/notifications.jsonl`.
It never exports machine token credentials.

The frozen benchmark entry remains at its original catalog address and forwards
to the same workload in this package. The workload and budgets are unchanged.
