# What belongs in the database

The local database (PGlite, `PSTDIO_HOME/pstdio.db`) holds structured data and references. Bytes live in files. PGlite has no autovacuum, every startup opens the whole database, and every storage owner's work reads it, so anything large or unbounded there slows the whole app and is hard to reclaim. Rule [0006.2.16](../../guidance/0006-engineering.md#2-system-design) states the rule; this page explains how to apply it.

## Isolated SQLite application

PS-1698 lets a local source build or its compiled host open a fresh SQLite home. The default remains PGlite. Unset database, account and storage overrides, use a new directory, and keep it separate from installed runtimes and backups.

```sh
trial=$(mktemp -d)
env -u PSTDIO_DB_PATH -u PSTDIO_STORAGE_PATH -u PSTDIO_ACCOUNT_FILE PSTDIO_HOME="$trial" PSTDIO_DB_ENGINE=sqlite \
  bun --no-env-file packages/pstdio/src/index.ts serve --foreground --host 127.0.0.1 --port 0
```

Reuse the same trial directory after clean shutdown to check persistence. The host refuses a PGlite directory, another application’s database and incompatible table definitions. There is no conversion or version upgrade. Keep the whole home together, including files and journals.

```mermaid
flowchart TD
  A[Dashboard and CLI] --> H[API and extension host]
  H --> S[Shared database services]
  S --> D[One SQLite connection per home]
  S --> F[Local file stores]
  D --> C[Projects, workspaces, sessions and settings]
  D --> R[Owners, records and resource numbers]
  D --> O[Operations and sync state]
```

The SQLite session uses the existing typed table definitions, a serial transaction queue, foreign keys and a write-ahead log. A service transaction owns the connection until it finishes. Nested transactions use savepoints. An extension declares query fields and ordering as data. It cannot create a physical index for each view. Simple scalar pages select rows in SQL. The host resolves relationships on demand and scopes equality lookups in SQL. Complex filters and sorts can still scan a collection on the host thread. Dependency ordering can retain all matches.

The source and packaged process tests create a project, execute commands in two installed extensions and check the same edits and number after restart. PS-1691 tracks performance and gaps. Qualification still needs large-home import and recovery, interactive latency under load, browser rendering and live multi-device sync. Do not point the trial at a working home.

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
