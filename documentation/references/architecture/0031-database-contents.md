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
The adapter accepts position order and a single status filter. The owner
maintains one ordering index and counts per group. It rejects stale cursors
and compares the observed revision again before publishing a conditional edit.

The fixture fixes project membership, numbers, definitions and schema
versions before opening the owner. It cannot change them across databases.
Queries still read each returned record for its revision. A sparse filter
can scan many positions. Measure both costs before adding indexes.

The normal application and packaged server still use PGlite. This experiment
does not cover project mutations, rendering, resource allocation, attachments,
text, custom views, background sync or upgrades. The B6 browser journey
and B1 and B2 startup checks remain separate requirements.

### Numbered creation experiment

PS-1700 tests the transaction boundary for mutable numbers on a separate
generated project. A host-supplied claim, the extension record, its card
fields and count, and both ordered operations commit together. Number and
resource identity are project-wide. Record and operation IDs are local to
an extension. Killing the process after the claim leaves all five changes
uncommitted, so retry can use the same number.

The fixture uses one index for card order. A second index on request owner
keeps equal keys in SQLite rowid order, so reading a short queue avoids a
sort of the whole owner. Other keys enforce identities and uniqueness. On
1,663 cards plus 167 from another owner, the queue index cost 48 KiB.
This creation-only test cannot settle edits. A local transaction cannot
guarantee that two separate relay streams become visible at once.

[Resource allocation](0008-extension-resource-identities.md) already permits
gaps. Planner requests a number before it saves a ticket. An interruption
between the calls can leave an unused number. That reservation must survive
and its number must stay unavailable. Keep the two owner streams independent.
A ticket arriving before its identity waits for the identity to become
visible. The creation test measured one possible local transaction and
does not justify changing the allocator or the extension contract.
