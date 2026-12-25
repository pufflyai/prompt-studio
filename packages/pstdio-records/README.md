# pstdio-records

Local SQLite records engine and merge rules, staged under [ADR 0184](../../documentation/adrs/0184-records-on-items-per-space.md).
The caller supplies a dedicated directory for each replica. Opening a replica does not convert an existing application home.

Each space has one SQLite file with an `items` table, durable pending saves, bounded refused/dropped
outcomes, kind declarations, reference indexes, asset staging metadata, and engine metadata. WAL and
`synchronous=FULL` are always enabled. A persistent SQLite lock file enforces one writer per records
file and releases its OS lock when its process dies. Asset bytes remain files.

```ts
import { LocalOrderer, openStore, Replica } from "pstdio-records";

const schema = { "example.tasks/task": { indexes: [["status", "updatedAt"]] } };
const store = openStore({ path: "/empty-home/records/project/project.db", schema });
const replica = new Replica({ store, device: "device-a", schema });
replica.orderer = new LocalOrderer();
const save = replica.save([
  { id: "example.tasks|task:1", kind: "example.tasks/task", set: { "/status": "todo", "/updatedAt": 1 } },
]);
await store.durable();
await replica.outcome(save.id);
store.close();
```

Group commit is on by default. `save()` updates the local view synchronously; callers must await
`store.durable()` before acknowledging a save. Live events, outcomes, and uploads wait for that
durability boundary. A disk commit failure rejects durability and prevents further writes. Failed
individual saves roll back to their savepoint without discarding earlier same-tick saves.

Kinds are owner-qualified (`core/preference`, `pstdio.planner/ticket`). Declarations survive restart;
changing a declaration replaces its partial indexes and rebuilds its declared references atomically.
Unchanged declarations do no collection scan at open. Index and reference paths accept dotted,
`$.nested.path`, and JSON-pointer forms. Windows have a 1–1,000 row limit and stable seek cursors,
including null sort values. Assets contribute `asset` references alongside declared link maps.

Only declared text pointers accept Yjs updates. `saveValue()` diffs a replacement against the visible
record and authors the corresponding text updates. Declared text values must be strings; clear an
existing text field with `""`. Removing it or replacing it with `null` is refused explicitly. Queued
text edits carry their complete authored Yjs state so a later edit remains independent of a refused
conditional predecessor.

New editors use the Yjs root `t`. Converted documents keep their seeded `content` root and original
character IDs so offline edits still refer to the same characters. Conversion prepares the same
seed as the released editor for declared text fields that have never been opened. Native frames
cannot edit seed or provenance maps, use their entries as characters, or mix the two text roots.

Each space owns a `<space>.db.documents/` directory next to its SQLite file. Back up or restore both
together under the writer lock. The 256 KiB record and 4 MiB save budgets apply to structured JSON.
A string moves to file storage only when the corresponding Yjs state produces that exact text.
Its key and empty placeholder still count. A plain replacement counts in full even if an old graph
remains. Document bodies, merge state and queued or recoverable text edits are stored in compressed
files. The engine verifies their length and SHA-256 on read. It flushes new files before committing
references, then reclaims unreachable files incrementally and at checkpoints. Deletions do not count
toward the JSON budget. Refused or partly dropped outcomes retain the latest 10,000 entries. Tombstones
are retained without pruning.

The sync package supplies an `Orderer`. Batches are contiguous relay sequences and device counters
are deduplicated independently of relay retention. At most one upload is outstanding per replica.
Offline folding preserves conditional and multi-record group boundaries, per-path bases, actors,
and source outcome identities through `Save.supersedes`. Upload batches target at most 4 MiB of
serialized saves; a single supported atomic save stays intact even if its envelope is larger.
An unknown or expired outcome resolves to `undefined`, including a save summarized in an adopted
state whose result this device never observed. A summarized device counter proves delivery, not
whether every field applied. Those summarized drafts remain in the bounded durable outcomes table
with internal status `unconfirmed`, available through `store.outcome(id)` for recovery. Actual no-op
calls retain a known success only in the current session.

Before a local-only replica adopts an existing stream, call `prepareJoin()` and await durability.
It atomically turns local canonical data and unsent edits into a base-zero pending queue; it returns
no changes to re-save. `adopt()` replaces the selected canonical buckets, replays that durable queue,
and clears quarantined positions covered by the adopted state.
An adopted new epoch clears all old-epoch quarantine positions. Empty canonical records retain
their identity through zero-position rebuilds and pending edits. If two offline creates choose the
same ID under different kinds, the first canonical kind wins; the conflicting atomic group is
refused with a recoverable draft, and later batches continue.

The maintained tests port the merge and SQLite storage contracts and bug classes 4, 6, and 8.
The ticket's 100k-item open, window, disk, and memory thresholds require separate evidence on the
specified runner. These unit checks do not qualify those performance gates.
