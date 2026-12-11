# pstdio-legacy-import

Temporary owner of the supported PGlite runtime, PostgreSQL schemas, services,
assets, and released upgrade chain. `pstdio-db` forwards its existing root and
`test-fixtures` exports here until the records/core-kind transition exists.
The dependency points from `pstdio-db` to this package, never back.

This relocation preserves the current runtime for existing homes. It does not
implement the Phase 5 clone/import/verification/cutover workflow, and it does not
make opening an existing home in SQLite safe. The opt-in 14-table SQLite core
lives at `pstdio-db/sqlite`; the full app still requires the legacy services.
See [ADR 0177](../../documentation/adrs/0177-local-data-on-sqlite.md).

The frozen benchmark entry remains at its original catalog address and forwards
to the same workload in this package. The workload and budgets are unchanged.
