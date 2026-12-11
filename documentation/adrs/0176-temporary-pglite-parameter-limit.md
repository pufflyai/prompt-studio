# Temporary PGlite bind-parameter limit

Proposed: 2026-12-08

Status: Accepted for PS-1119.

## External limitation

PostgreSQL accepts up to 65,535 bind parameters in one statement. PGlite 0.4.6 decodes the statement's parameter description count as a signed 16-bit integer. A statement with 32,768 to 65,535 parameters then desynchronizes the connection without an error: every later read in that runtime returns no rows. Projects disappear from `GET /v1/projects` and project routes answer `Unknown project`, although the data is intact. Larger statements throw a `RangeError` instead.

## Decision

Every PGlite handle the database opens rejects a statement with more than 32,767 parameters before PGlite parses it, with `DatabaseParameterLimitError`. The statement fails and rolls back its transaction; the connection keeps answering. Callers that pass record IDs to `IN (...)` lists keep chunking them, as ordered record projection now does in pages of 1,000.

The guard lives in `packages/pstdio-legacy-import/src/db/query-parameter-limit.ts` and wraps `query` and the `sql` template tag on the engine and its transaction handles. A transaction's `sql` calls PGlite's internal query directly, so the guard rebuilds it on the limited `query`. `exec` takes no bind parameters and stays unwrapped.

## Removal

Remove the guard after a PGlite upgrade decodes the parameter count as unsigned. Verify that a statement with 40,000 parameters followed by a project read returns the project, then delete the module and its test.
