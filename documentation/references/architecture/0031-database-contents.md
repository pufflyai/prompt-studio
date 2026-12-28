# What belongs in the database

The local database (PGlite, `PSTDIO_HOME/pstdio.db`) holds structured data and references. Bytes live in files. PGlite has no autovacuum, every startup opens the whole database, and every storage owner's work reads it, so anything large or unbounded there slows the whole app and is hard to reclaim. Rule [0006.2.16](../../guidance/0006-engineering.md#2-system-design) states the rule; this page explains how to apply it.

## Belongs in the database

| Data | Examples |
| --- | --- |
| Rows that are queried, joined, or indexed | projects, workspaces, sessions, settings, automation runs |
| Small current state and its revision | record values, cursors, receipt roots, sync positions |
| Ordering and identity facts that must commit atomically with other rows | operation ids, receipts, outbox entries, retry fingerprints |
| References to bytes | an asset's sha256 and byte length, a blob or node id, a file id |

## Does not belong in the database

| Data | Where it goes |
| --- | --- |
| File contents, attachments, images, archives | Asset store: `PSTDIO_HOME/storage/asset-bytes/` ([assets guide](../../guides/sdk/0002-assets.md)) |
| Transcripts and session logs | Session log files: `PSTDIO_HOME/storage/personal-history/` |
| Encrypted relay index nodes (receipt, log, and history indexes) | Index node files beside the database: `PSTDIO_HOME/pstdio.db-index-nodes/` ([below](#encrypted-index-nodes)) |
| Cached copies of relay or remote data | Files with an eviction rule, never rows |
| Document snapshots or exports | Files, written by the feature that needs them |

## Before adding a column, table, or document kind

1. Is any value larger than a few KiB, or does the number of values grow with use? Store the bytes in files and keep a reference.
2. Is it a cache? Write down how entries leave: a byte budget, reachability from saved roots, or the owner's deletion. A cache without an exit rule is a leak.
3. Is it history? Say what is kept and what removes the rest. Immutable and append-only data still needs a collector.
4. Who deletes it? Project deletion, extension data removal, and extension renames must reach the files too.
5. Does a foreign key cascade into it? Index the foreign key's columns, or every parent delete scans the table.
6. Measure it on a large real home with the pstdio-dev **Storage** page before shipping, and time startup on a clone of that home.

## Encrypted index nodes

The relay stores record receipts, append logs, and personal history as trees of immutable encrypted nodes. Each change writes new nodes and a new root; nodes only the old root reached stay behind. Each device keeps copies in `<database folder>-index-nodes/<project>/<extension>/<kind>/`, one file per node holding its validated edges and ciphertext. The folder belongs to its database: `createDb` attaches it, so a database opened from another path never touches this home's nodes.

| Kind | What it is | When nodes leave |
| --- | --- | --- |
| `receipts` | The full writer's durable copy of its receipt index. `replay()` re-uploads it after true relay loss. Each write is fsynced, file and folder, before it returns, and therefore before a root naming the node is saved. | Once per runtime, when an owner first connects and before its receipt index exists: nodes that neither saved root (`storage_ordered_owners.receipt_root`: `root` and `published`) reaches through known edges are removed. |
| `logs` | A cache of relay index nodes for logs and personal history. Their roots live on the relay, and pending uploads keep their own bytes. | Least recently read nodes leave once the owner's cache exceeds 128 MiB. Nodes written in the last 10 minutes always stay. |

Collection follows the relay's rule ([blind relay](0029-blind-relay.md)): a node stays while a root needs it. Missing nodes, damaged files, and nodes whose edges are not yet validated end a traversal. Anything only reachable through them was downloaded and is still on the relay while a root needs it, so removing the local copy costs one download. A node this device wrote always records its edges before a root naming it is saved, so the device never removes its only copy of something a saved root needs. A failed collection only logs a warning; it never stops an owner from syncing.

A damaged or truncated node file reads as missing and is deleted. Deleting a project removes its folder at the next start. Removing an extension's data removes the owner's folder. An extension identity rename moves the files right after it moves the rows, at startup or at runtime.

Until PS-1195 these nodes were base64 JSON inside `storage_documents` rows (`["ordered-index-blob", id]`) and nothing removed them. One Mac reached 6.6 GB of those rows. Startup copies reachable receipt nodes to files and clears old index rows for owners involved in identity renames before changing their keys. It schedules the remaining stale rows for [background database maintenance](0025-database-upgrades.md#cleanup-and-disk-maintenance). An owner whose rows cannot be read keeps them and is retried on the next start.

## Known exceptions

These columns still hold bytes. Each needs a move or a recorded size bound; new code must not add to the list.

| Column | Content | Status |
| --- | --- | --- |
| `storage_documents.state`, `storage_document_updates.update` | Yjs record and text document state | Bounded by the 256 KiB record limit and update folding; history is not compacted yet. |
| `native_document_rooms.state`, `native_document_room_updates.update`, `native_document_file_projections.baseline`, `.pending` | Native editor documents and file copies | Needs a size bound or file storage. |
| `recovery_point_owners.records`, `.metadata` | Gzipped recovery copies of records | Needs file storage. |
| `storage_log_entries.entry`, `.envelope`; `storage_record_outbox.frame`; `storage_ordered_records.state`; `storage_ordered_operations.envelope`, `.admission`; `storage_ordered_owners.receipt_root` | Sync frames, envelopes, and small ordered state | Small per row; measure growth before relying on that. |

## Isolated SQLite host study

PS-1698 exercises one generated Planner project in
`packages/pst-api/src/test-utils/sqlite`. The project list and lookup routes run in process with the same project visibility checks as the installed host. The current host storage API calls a
test adapter. Planner uses its normal page reader and index declarations.
The default board uses position order and a single status filter. The owner
maintains one ordering index and counts per group. It rejects stale cursors
and compares the observed revision again before publishing a conditional edit.

The fixture fixes the project ID and schema versions.
PS-1701 adds a separate core record owner for the one declared prefix.
The host reserves a number before Planner saves a ticket. Each owner saves
its own record and pending operation in one transaction. An unused number
stays reserved. The core projection stores the numeric value as a padded
position so the existing ordering index also supplies the allocation floor.
The writer checks the owner revision inside the transaction. Checking
only the new resource ID would allow two writers to claim the same number.

After seeding, the fixture records the two file identities in project metadata.
This detects an incomplete seed or a file from another generated home.
It cannot detect a stale backup of the same file. The fixture accepts only
new local reservations and generated creates. Its projected shorthands
assume immutable numbers. Alias history, incoming tickets before their
numbers, competing offline allocations and renumbering still require the
[existing sync rules](0026-synchronization-contracts.md).
Queries still read each returned record for its revision. A sparse filter
can scan many positions. Measure both costs before adding indexes.

### Local application metadata

The isolated host opens an explicitly created `core.sqlite`. It checks the
application and schema versions before admitting a home. The application
stores projects by ID. One preference owner represents a scope, owner ID
and extension. A partial index links those owners to their projects for
deletion. Individual preferences use a small owner number and a key.
This avoids repeating long identifiers in every value and cascade index.
Environment identity and global settings use the existing preference
keys. A partial settings change commits in one transaction. The normal
settings routes publish the resulting row only after it commits.

Extension settings, skill overrides, automation choices and webview
preferences use the same owners and value table. A skill patch preserves
omitted fields. Webview writes count the serialized UTF-8 bytes across
that extension's scopes inside the write transaction, excluding the old
value of the key being replaced. The existing 16 KiB per value and 256 KiB
per extension limits apply. The test host accepts webview preferences for
the user, project and project device. Workspace and session scopes and
changes of extension provider remain unsupported.

The project service can create, rename and delete an empty local project.
Deleting a project also removes its preferences. An installed extension
blocks deletion because its journal lives in a separate file. Removing the
registry row alone could orphan tickets and their numbers. Membership,
project setup and extension lifecycle still need a coordinator.

The normal application and packaged server still use PGlite. This experiment
does not cover the full project endpoints, rendering, general resource allocation,
attachments, document text, arbitrary views, background sync or upgrades. The B6 browser journey
and B1 and B2 startup checks remain separate requirements.

### Installed sources in the isolated host

A local source has its own ID, one unique path and the extension ID
declared by its package. Project membership records the source ID and
whether the source is enabled. Two projects can share the package.
Their settings use different project instance IDs. The board and ticket
records still use the stable extension ID.

```text
Project  ──┐
           ├─ Project installation → instance settings
Source   ──┘
  └─ Stable extension ID + project → board and ticket owner
```

The unique path constraint adds one index. The membership primary key
starts with the project ID. Listing all projects for a source scans
memberships. The normal application reader fetches the source list once
and joins it to the project's installations in memory.

The worker accepts only the workspace Planner package. It checks the
stored path against the checkout before loading code. Disabling Planner
blocks new commands and survives restart. Registration supplies the loaded
status. Discovery, upgrades, switching providers, historical aliases and
coordinated uninstall remain outside this study. The host cannot revoke
an operation that already started on another connection.

### Planner command and Activity

The command test uses the real `update-ticket` function with a ticket ID
and displayed status name. The legacy lookup may read the former ticket
address and move marker. Only the current ticket may be written. Its
replacement must preserve every field except status and update time.
The host checks these values and the destination definition against the
same owner revision before committing.

A separate local Activity journal uses the existing append and replay rules.
It stores the resource and retry key together in its existing ordering index.
The command returns after writing Activity and emitting a local event.
The ticket transaction also saves the pending Activity request. The host
removes it only after the journal accepts it. Opening the command host or
starting another move retries pending requests with their original keys and
labels. A failed retry blocks the command host until the journal works again.
Readers may see a changed ticket before its Activity appears. Recovery records
the delivery time and does not replay the local event.
The direct test calls the command in process. A separate worker test loads
the workspace Planner package with the project runtime catalog. The host
dispatches the same API command, resolves the resource through Planner,
checks Activity access and emits the extension change event. The normal
Activity store uses a single lookup on the existing ordering index for
retry detection. Batch identity and record reads accept at most 100 IDs.

The catalog registers logical definitions in memory. Loading it adds no
physical Planner indexes. Only the queries covered by the fixture work.
The enabled source points at the workspace package. Project metadata is
generated. The test excludes account permissions, installed upgrades,
attachments, remote changes and the desktop.

### Local save decisions

PS-1703 distinguishes a new project that has never joined a relay from a
device that is temporarily offline. The isolated host can open the two
record owners with local authority. For each structured save, the existing
ordered policy decides the operation against the current records. The
request identity, decision, records, projected fields and counts commit
together. The SDK still reports a local save. No network has confirmed it.

The other file type keeps an ordered request for later delivery. A writer
cannot reopen it with local authority. A local file cannot connect to a
relay or accept a foreign pending dependency. This experiment has no
transition between the two types. Joining a relay would require adopting
the canonical records and retry history under the existing sync rules.

### Planner settings and definitions

The extension owner stores three settings and six initial statuses alongside
the tickets. Both backends use the same SDK mapping for key and collection
operations. A status query reads a range of record IDs from the primary key.
Tombstones stay in the journal and are omitted from the page. A changed
owner revision invalidates the cursor. There is no second copy of the
definitions or extra index for each collection.

Each conditional update reads the current value and stages one edit.
The writer rechecks the owner revision before committing. A concurrent
change makes the SDK condition run again. A move requires an existing
status, and a status with cards cannot be deleted. These checks cover one
generated project with no published packages. The relay fixture rejects
writes that need publication state. Notifications reach listeners on
the writing handle only. General extension migrations and published
package selection remain untested.

### Saved Planner view

The second query path measures a saved view with archive, status and
priority filters, a text search and newest-first ordering. It reads a
projection of each card, with a numeric creation time for ordering.
SQLite sorts the matching keys and fetches fields for at most one extra
result. Equal creation times use position and then record ID. Each cursor
carries all three keys and the revision.

After a stale continuation the dashboard can request the same offset
without the old cursor or revision. Both supported ticket orders apply
the offset in SQL after filtering. A deep offset still visits earlier
matches. Sorting by creation time can retain as many keys as the offset
plus the page size and one extra. The ordinary next page uses a cursor.

Filter counts use the same predicates as pages. For dependency counts
SQLite builds two temporary sets of active ticket links. The Planner SDK
can request several counts for the same filter. Each request scans the
summaries again. Another ordering index would leave those counts unchanged.
This cost grows with the project.

The worker test dispatches the board query with the saved filter and sort
parameters. In 1,000 generated tickets it searches 975 matches, checks
two pages, moves a ticket, rejects the stale cursor and reopens the ticket
and board. It also checks a narrower search, restarts at row 50, continues
using a fresh cursor and reads the last five matches by offset. A counts-only request returns no rows and has no cursor. Keep
the continuation from the page that returned rows. The test supplies
the view settings directly.

A separate test creates, edits and selects a view through the board HTTP
routes. It reopens the isolated home, reads one view, then fetches the
selected view by ID because it falls outside that page. Planner uses the
stored filter to return 60 of 180 generated tickets across two pages.
Moving one ticket invalidates the old cursor and changes the first page.

```text
Project
  ├─ Board views by project and view ID → settings, filter, sorts, order
  └─ Project preferences by extension and board → one selected ID
                                                    ├─ saved view
                                                    └─ built-in view
```

The selection has one owner. SQLite derives the default flag when
reading a saved view. Deleting the selected view clears its preference
in the same transaction. This differs from PGlite’s stored flag and
metadata. A future importer must translate both. The isolated core
requires format 4 and refuses older trial homes.

The table uses the project and view ID as its primary key. Listing a
board examines the project’s saved views and sorts matching rows.
There is no secondary index. Position filters walk the existing ticket
order until the page and one extra match are known. Selective filters
can still visit the entire projection. The board test uses one local
Planner installation and exercises neither synchronization nor the UI.

The study accepts tickets with instant creation dates, parent paths,
milestone placements and dependency blockers. It cannot answer review
filters on data with review records. Legacy dates,
general related queries, arbitrary sorting and multi-select statistics
need separate support. Neither the in-process reader nor the worker test
covers browser scrolling, layout or the packaged B6 journey.

### Local ticket files

The isolated worker runs Planner’s commands to create a ticket file,
load its contents and save an edit. The native editor is outside this test.
The caller passes the version from the load command back to the isolated
host on save. This check is specific to the study. The public SDK and
the packaged editor have no new version guard. A ticket keeps the file ID, name and a reference to
a file record. That record belongs to the same extension journal and
points to immutable bytes in the existing content store.

```mermaid
flowchart LR
  subgraph Journal["One SQLite transaction"]
    Ticket["Ticket and file list"] --> File["File metadata and hash"]
  end
  File --> Bytes["Verified content in the project’s asset directory"]
```

The host writes and verifies the bytes before it commits a reference.
For these two editor commands it holds the proposed file change until
Planner saves the ticket. The transaction verifies the owner revision
and commits both records together. A concurrent change in this owner
can reject a save even if it affected another ticket. The editor must
then reload. A failed save can leave unreferenced bytes. Collection,
power loss during filesystem updates and resumable remote transfers
still need separate verification.

A file lookup uses the existing record key. Listing a resource’s files
scans the file key range, filters by scope in SQLite and reads matching
metadata in batches. The SDK returns the full matching list. The resource
scope selects the list. The project and extension define who can read a
file by ID, including an attachment uploaded at project scope.

The generated local project includes the marker that redirects old ticket
collection reads to the current keys. The reader checks for any remaining
unmigrated ticket before reporting an empty legacy result. An owner with
both kinds of ticket still requires migration. The isolated path has no
general command transaction, collaborative text or relay support for files.
