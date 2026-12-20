# Temporary Windows index file publication workaround

Proposed: 2026-12-18

Status: Proposed, pending native qualification.

## External limitation

Personal history must be able to publish validated edges without exposing a partial encrypted node. The [Windows storage job](https://github.com/pufflyai/prompt-studio/actions/runs/50363405685/job/155380893972) reported EPERM on the atomic rename from a closed staged file over a log cache node. The trace cannot identify which handle blocked replacement. Windows readers can deny delete sharing, as described in [ADR 0104](./0104-temporary-windows-database-publication-retries.md). The runtime cannot notify us when an external reader releases its handle. A preflight check would race the rename.

## Temporary workaround

Use the database package’s existing bounded Windows sharing policy for atomic replacement of staged index nodes. Only EPERM, EACCES and EBUSY on Windows can delay the same rename, by 10, 20, 40, 80 and 160 ms. Keep the prior file visible until publication. Keep the hard-link creation path, durable receipt flushes, error propagation and staged file cleanup. The sync operation and tests run once.

## Limitations

A permanent denial can add 310 ms of waiting. It still fails, as does a lock beyond this window. This does not coordinate concurrent writers.

## Removal

Return index replacement to a single rename once the supported runtime can atomically replace these files while readers finish, or the storage layout no longer replaces an existing node. Verify the reader case and the personal history sync suite on Windows. The independent database home recovery policy in ADR 0104 remains in force.
