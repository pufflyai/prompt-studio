# Records on SQLite items with one stream per project space

Proposed: 2026-12-10
Status: Accepted design; implementation is gated and incomplete.

## Decision

PS-1476 ports sync-lab's `db:items` engine into `pstdio-records`, with production
relay transport in `pstdio-records-sync`. The Phase 0 decision was approved on
2026-12-10 in Planner decision `01a25f7e-731c-7e54-a851-2633e785a31e`.
The target serves core state, sync and extension isolation (RB 1.A.3), through the
same public interfaces for first-party and external tools (RB 1.A.4.2).

Each project has one shared space and one private space per user. Each space has
one replica, one SQLite file and one encrypted relay document (`records-v2`).
Extensions share the stream while owner-qualified kinds and API permissions
enforce isolation. Cross-owner commits can be atomic inside a space; cross-space
commits are refused because files and encryption keys differ.

## Local store and merge

One `items` table holds visible values, canonical state while pending, compressed
per-path stamps, references to collaborative text files, deletion markers and bucket identity.
Per-kind partial indexes serve bounded seek queries. A derived `refs` table indexes
declared links and asset references. Pending saves, bounded outcomes, kind
declarations, engine metadata and staged asset references commit in the same file.
Asset bytes remain files. The staged engine writes document bodies and Yjs editing
state to immutable files in each space’s own directory. A missing or corrupt file
fails the read. The JSON budget counts field names and empty placeholders for
strings verified against their editing state. Other strings count in full, even
when a previous edit left stale text state (RB 7.A.12, RB 7.A.13).

The writer flushes each file before publishing its hash and byte length in SQLite.
After commit, collection checks current rows, queued edits and retained recovery
drafts before removing a file. Checkpoints also reclaim files left by interrupted
writes. Backup and restore must include the space’s document directory.
WAL, full durability, group commit and a single-writer
lock are required. Publish live changes only after the commit is durable.

Port all thirteen sync-lab rules: relay order, per-field base checks, shape merge,
delete wins, conditional saves, atomic groups, declared collaborative text,
fractional positions, idempotent delivery, offline folding, state-plus-tail
catch-up, relay rebuild and local live changes. Clock time never resolves edits.
Preserve existing position keys and record addresses during import. Retain the
256 KiB record and 4 MiB group limits. Refused or partly dropped outcomes retain
the latest 10,000 entries. Tombstone pruning is deferred beyond the first release;
delete-wins must not depend on the unproven proposed pruning rule.

## Production relay

Keep `services/relay`, including its accounts, permissions, quotas, encrypted
objects, sequence ordering and compare-and-swap latest states. Do not port the
prototype relay. Protocol 2 clients send one batch at a time per replica, reuse
stable update IDs on retry and deduplicate by device counter after relay pruning.
Incomplete replicas never compact or found a stream.

Latest states contain an encrypted manifest with at most 256 bucket-page blobs,
an encrypted device-counter summary and a contiguous tail position. Dirty buckets
alone are rebuilt. Across all replicas, at most 16 object requests to a relay may
be in flight. Existing shared live transport carries change notices.

Phase 2 adds protocol 2 acceptance and single-request blob PUT up to 8 MiB.
Protocol 2 uses flat state blob references to protect pages. Keep the v1
`blob-references-v1` capability, manifest routes and descendant reachability while
v1 clients remain supported. Remove the graph only after every affected project
has cut over and its 30-day v1 read window has ended: unchanged v1 clients negotiate
that capability even to read, and old states still need their descendants retained.
Changes to `/live` payloads require evidence that notice-then-read misses the
visibility gate. The forced per-project cutover and HTTP 426 belong to Phase 6.

## Optional committed live updates

The Phase 2 metadata-only path missed its original 30 ms visibility estimate: the
retained 100k fixture observation at `3c3a503b2b` was 53.086 ms p50. Different CI
hosts do not establish a regression from the independently proven head-read skip.
The optional path in plan §3.4 therefore uses explicit live protocol 3; live 2
remains the default, with its strict metadata-only schema and unchanged clients.
The relay accepts both versions and echoes the requested version. Records-owned
connections request 3. A supplied shared live-2 connection remains a correct
metadata fallback; the later host integration must explicitly create live 3.

Only fresh HTTP-v2 append commits opt into an internal stored-update notice.
Direct storage and v1 callers keep metadata-only notices. Referenced blob batches
stay on HTTP. The entire serialized inline frame must fit both the configured
live-message limit and 64 KiB. One optional frame per hub may wait behind the
existing project permission fence; excess notices degrade to metadata. A busy
records owner discards further optional bodies before queueing metadata. No
payload cache, new topic, client-published authority or cross-process notification
channel is introduced. Existing private/project permission and socket backpressure
rules still apply.

On 2026-12-12 the user set the Phase 2 visibility criterion to p50 ≤ 40 ms and
p95 ≤ 60 ms on the unchanged 100k-row/200-sample workload. The superseded 30 ms
figure came from a prototype estimate (13 ms plus one read round trip), not a user
requirement. Keep the existing bootstrap, correctness and cleanup criteria.
PS-1494 is parked without implementation: its unmerged writer-readback-skipping
spike measured 31.909067 ms p50, and the roughly 6 ms benefit does not justify the
guarded-append protocol risk. Retain the failed spike as evidence; it does not
qualify the production path under either criterion.

The receiver applies only the next sequence at its known state ID, after current
attempt and durability checks. Invalid optional bytes fall back to canonical HTTP
without advancing or quarantining; SQLite failures still propagate. Fast applies
use the same durable merge and existing byte-based compaction scheduling. Lost,
large, gapped, new-state and live-2 notices keep the ordinary catch-up path.

Deploy server support before opting clients into 3; there is no silent protocol
upgrade or downgrade. The existing document watch is process-local, so this path
does not establish cross-node HTTP/live fanout. Performance qualification still
requires the unchanged 100k/200-sample CI workload; local focused checks do not
replace that gate.

## Relay restore boundary

Canonical history is immutable within an epoch. A joined replica rejects any
older authenticated epoch, even if its head sequence is equal or higher.
Within the same epoch it rejects a head that moved backward. A nonempty
stream missing the replica's previously known state cannot authenticate a
replacement epoch, so the reader rejects it too. The reader retains canonical
data, cursor and pending edits, and blocks uploads across restarts until the
known history returns or a newer authenticated epoch is adopted. A complete
survivor can still found a new epoch on an empty relay.

Head and state metadata cannot detect a same-epoch rollback after its tail has
regrown past the device's accepted head while retaining the same state. Restore
operators must refound the epoch before accepting writes to restored history.
This boundary does not implement canonical rewind or recover drafts from lost
relay history.

## API and rollout

The later extension API transition introduces manifest `kinds` and
`ctx.storage.records`. Deprecated storage APIs are removed together in one
breaking release without a shim; first-party extensions migrate in that release.
Follow RB 6.A.32 and the existing API versioning procedure: add and deprecate
replacements before removal where required. Phases 0–3 do not remove the released
SDK storage surface. The client records package and dashboard migration are
separate work under PS-1477, not part of this phase assignment.

In the new API, `resources.allocate` receives the resource kind, `operationId`,
and an initial record `{ kind, value }`, with an optional chosen ID or ID prefix.
It returns the resource identity after the initial record and its core-owned
readable number are durable in one space transaction. `allocateMany` receives
one to 100 such records and authors one atomic group. Identical retries reuse the
stored IDs and numbers; admission is checked before any fresh ID or number is
chosen. The released allocation API remains on its explicit legacy version
during staging. Separate number reservations followed by a later record save do
not satisfy atomic creation.

Ship bridge release B for at least 14 days before release N. Cut over each project
only through the later founding/waiting/adopting protocol, preserving unsynced
edits and preventing late devices from overwriting in-sync edits. Retain v1 reads
for 30 days after that project's cutover. These are minimum release gates, not
approval to publish or cut over now. Nothing ships to users before Phase 6 passes.

The offline converter identifies local-only kinds in the private import metadata.
When a peer has already founded the space, the returning device keeps the peer’s
version of an existing item. It saves any different local value in a verified
recovery file on that device. For absent items it queues a conditional creation
with `legacyCreate` on the unreleased v2 wire. All replicas check that the ID is
still absent when ordering it, including after a concurrent create or deletion.
A lost race retains the local copy. The staged reference keeps its document and
asset bytes reachable until explicit dismissal or space deletion. These local
copies have no shared operation outcome.

## Validation and relationship to earlier decisions

Phase 1 ports merge, storage and relevant bug-class cases, including durability
and indexed windows. Phase 2 proves all merge rules, reconnect/rebuild and
three-device convergence against the real production relay. The ticket's 100k
open, window, disk, bootstrap and visibility gates require CI evidence. New
performance workloads require the repository's explicit benchmark authorization;
do not silently extend the frozen benchmark catalog.

The old ADRs remain accurate for the supported runtime while this work is gated.
ADRs 0096, 0099, 0100 and 0102, and the storage, receipt and compatibility parts of
0137, are superseded only when their implementations are replaced. The merge rule
that late devices do not overwrite newer edits (0139) remains. Native files and
extension migrations retain their owning contracts until their later transition.
