# Host Records manager

`createAppRecordsServices` opens one real `pstdio-records` Store/Replica per project or
private space. The current composition supplies local ordering for never-joined
spaces; a previously joined space queues offline saves until a transport is attached.
Relay attachment and provider/extension API composition are separate integration work.

The host binds a canonical owner before exposing `Records`. Plain IDs, kinds, references,
query cursors and observations cannot select another owner. Queries require declared
equality prefixes and order indexes. Asset transfers stage and verify immutable file
bytes before records can reference them.

Operation admission fingerprints the original request before diffing. Pending receipts
and the latest 10,000 terminal outcomes survive restart. Identical retained requests
reuse the stored result; changed requests are rejected. Unconfirmed results retain their
draft and are never inferred successful or silently re-authored. Evicted IDs have no
remaining duplicate-detection guarantee.

Observed positions bind space, owner, epoch and a host-local generation. A bounded
10,000-path journal catches overlapping local writes, including pending saves, while
allowing disjoint paths. Observations expire after reopen or journal eviction; callers
must read again. This guard preserves local conditional behavior without changing the
engine's remote merge rules or introducing a distributed lock.

Private account leases carry the exact `HistorySourceOwner` pair of manager origin and
account ID plus an abort signal. The pair is hashed only in filenames; history's durable
per-entity claims remain authoritative for publication. The preference router uses
device, personal, then team precedence and ordered, resumable scope transitions. Its
owner admission serializes local quota checks and writes. Usage sums actual encoded JSON
bytes in SQL across owned spaces. These operations are not cross-file transactions.

Global preferences without project context remain in `app.db device_preferences`
for this release; direct global core preference operations need no sign-in.
Webview quota checks retain the aggregate usage calculation, including current
private project preferences when an account lease is available. Account-wide
preference storage is deferred to PS-1499. Project-scoped personal preferences
keep the private-space route.

A device has one user. Sessions and workspaces keep their persisted account claim
through sign-out, restart and later edits; genuinely unclaimed history is adopted
by the first authenticated sign-in. Private history link composition still needs
its implementation before whole-app SQLite qualification.
