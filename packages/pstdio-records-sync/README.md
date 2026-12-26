# pstdio-records-sync

Production relay transport for the experimental SQLite records engine (PS-1476,
Phase 2). The supported host does not construct it until the later records API
integration. Use scratch homes; this package does not convert an existing home.

`RelayTransport` attaches to a `pstdio-records` replica and derives the space's
`records-v2` document from an injected `SyncSpace`. The host supplies relay access
and the project's shared live connection. `connect` and `synchronize` drain a
contiguous state-plus-tail, upload durable batches one at a time, and replay
pending work after reconnect. `disconnect` cancels owned work and subscriptions.

State pages are compressed, sealed flat blobs. Dirty pages alone are rebuilt;
publication uses the relay's compare-and-swap state API. Large atomic saves use a
referenced encrypted blob without relaxing the relay's existing update limit.
Object requests share a sixteen-request cap per relay origin across replicas.
Unreadable updates quarantine their sequence; incomplete replicas cannot publish
or rebuild a relay. Adoption of a complete state repairs covered sequences.

The relay accepts protocol 2 while preserving protocol 1 capability responses,
manifest routes and descendant retention through project cutover and the promised
read window. Converted replicas request project cutover before founding or joining
the records stream. The host controls when to connect them.

Real-relay integration tests run through the repository's isolated PostgreSQL and
object-store runner. See [ADR 0184](../../documentation/adrs/0184-records-on-items-per-space.md).
