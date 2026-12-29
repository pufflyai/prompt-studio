# What belongs in the database

Prompt Studio keeps structured state and references in SQLite at `PSTDIO_HOME/pstdio.db`. Files hold large content. Rule [0006.2.16](../../guidance/0006-engineering.md#2-system-design) covers the storage boundary.

## SQLite application

The CLI, API and installed extensions share one SQLite worker. The installed application selects the [upgrade worker](../../../packages/pst-db-migration/src/worker.ts). It takes the same home lock as the SQLite worker and loads the converter only for an older installation or an interrupted switch. The lock stays held through the first SQLite open and until the connection closes.

`pst-db` owns SQLite. It has no dependency on `pst-db-migration`. Opening the SQLite worker directly refuses a legacy directory. The migration package imports the SQLite schema and shared storage helpers, owns both PGlite versions, their journals and assets, and exposes offline conversion separately. The executable still ships those assets. The two packages run in the same process. A fresh home and a converted home both use SQLite for normal operation.

### What changes in the stored model

The [SQLite tables](../../../packages/pst-db/src/db/sqlite/tables.ts) define the application model. The same definitions drive the queries and the strict SQLite schema. Only a conversion or recovery of an older home needs the [PGlite schema](../../../packages/pst-db-migration/src/db/schemas.pg.ts). The converter still includes code for reading old documents, admitting pending edits and repairing older release formats. A normal SQLite open does not start that engine.

Both models have 29 tables and 36 foreign keys. A record with pending changes needs both its visible value and its last confirmed state. Those share a row in `records`. An authored save can affect several records, so it has its own identity in `operations`.

| Data | PGlite | SQLite |
| --- | --- | --- |
| Resource numbers | Stores prefix, integer and shorthand | Computes shorthand from prefix and integer. The unique key still includes project, shorthand and resource. |
| Receipt coverage | Stores a Boolean alongside the per-epoch decisions and proof time | Uses the decision map and proof time. Rollback reconstructs the Boolean. Archived saves keep their durable page format. |
| Query definitions | Stores each definition with its generated database name and auxiliary cache metadata | Stores declarations by name on the owner. The import drops formatting caches and repeated identity projections. |
| Physical layout | 324 stored columns | 322 stored columns and one virtual column. Eight compound primary keys store the rows directly using `WITHOUT ROWID`. |

SQLite has 39 explicitly declared indexes. Eight tables no longer need a separate primary-key index on top of a rowid table. Creating another extension view does not add a database index.

The diagram shows all tables and foreign keys. Each arrow points from the referencing table to its parent. A resource link has separate owners for the two endpoints.

```mermaid
flowchart BT
  activity_events --> extensions
  activity_events --> projects
  asset_transfers --> owners
  automation_runs --> projects
  board_views --> projects
  credentials --> projects
  documents --> documents
  documents --> owners
  file_projections --> documents
  file_projections --> owners
  files --> projects
  operations --> owners
  owners --> projects
  preferences --> projects
  project_extensions --> extensions
  project_extensions --> projects
  records --> owners
  recovery_point_owners --> recovery_points
  recovery_point_owners --> owners
  recovery_points --> projects
  resource_links -->|source| owners
  resource_links -->|target| owners
  resource_numbers --> projects
  resource_prefixes --> projects
  session_queue_entries --> sessions
  session_submissions --> projects
  sessions --> files
  sessions --> projects
  sessions --> workspaces
  skills --> projects
  log_entries --> log_streams
  log_streams --> owners
  history_rows --> owners
  history_sources --> owners
  workspaces --> files
  workspaces --> projects
```

### Upgrade an installation

Stop all processes using the installation and make a complete backup after clean shutdown before trying a nightly. Keep enough free space for both databases, temporary files and the backup. Never copy a live PGlite directory. Keep the original application available.

On first launch the worker takes the existing home lock. It uses the previous release’s schema and file upgrades, reads the admitted PGlite database in a transaction and checks each copied value, sequence position, foreign key and SQLite integrity. A 0.45 home still follows its established export and retirement path. Its projects remain in the export and the old database under `backups/`. It starts empty.

The worker syncs the new file and a receipt before moving the old directory to `pstdio.db.before-sqlite/pglite`. It publishes the new file at the previous path. Uploads and document files stay in place. The retained database reflects the legacy admission step. It cannot replace a full backup or recover later SQLite edits.

If conversion stops, close the app and preserve the whole home, including sidecars and any conversion folders. Free space if needed and retry. A restart can finish the interrupted switch when the candidate matches its receipt and the retained source exists. If verification fails, keep both copies and restore a complete backup into a separate directory. Do not initialize a new database over the failed home. To carry later edits back, use the reverse conversion below. Windows supports retry after process interruption. Power-loss durability across the directory moves has not been verified.

An interrupted conversion can leave an empty `postmaster.pid`. While holding the exclusive home lock, Prompt Studio can move that empty file into its previous conversion folder if the PostgreSQL control file still records a clean shutdown and matches the checksum saved before conversion. If verification fails, preserve the home and restore a closed backup. Never remove lock or PID files by hand.

### Test a private home

```sh
trial=$(mktemp -d)
env -u PSTDIO_DB_PATH -u PSTDIO_STORAGE_PATH -u PSTDIO_ACCOUNT_FILE PSTDIO_HOME="$trial" PSTDIO_DB_ENGINE=sqlite \
  bun --no-env-file packages/pstdio/src/index.ts serve --foreground --host 127.0.0.1 --port 0
```

Reuse the trial directory after clean shutdown to check persistence. The optional engine flag requires an explicit home and rejects storage overrides. Startup refuses foreign SQLite files and incompatible SQLite table definitions.

```mermaid
flowchart TD
  A[Dashboard and CLI] --> H[API and extension host]
  H --> S[Shared database services]
  S --> Q[Transaction queue]
  Q --> D[SQLite worker]
  S --> F[Local file stores]
  D --> C[Projects, workspaces, sessions and settings]
  D --> R[Owners, records and resource numbers]
  D --> O[Operations and sync state]
```

One worker owns the connection, foreign keys and write-ahead log. A transaction owns the queue until it finishes. Nested transactions use savepoints. An extension declares query fields and ordering as data. It cannot create a physical index for each view. Simple scalar pages select rows in SQL. Complex filters and sorts can still scan a collection on the worker. Dependency ordering can retain all matches. The worker reuses up to 16 small count or empty results until the database changes, a transaction rolls back or the connection closes.

### Rehearse an offline conversion

Use a separate, complete, private backup taken after clean shutdown on the same platform. Never copy a running PGlite database. Leave the installed home and the original backup alone. Project recovery exports omit parts of the home. A successful conversion cannot prove all external data was included.

Include the extension revision cache. Published extensions can share files within one release. The converter verifies those links and copies the files independently. It updates the copied release receipts, runtime paths and webviews for the new home. Missing receipts or files can block conversion.

Some project folders contain installed extensions under `.pstdio/extensions/`. For a registry install missing from the backup, the converter can restore the editable source from its verified release cache. The manifest and installed source hash must match before publication. For local installs or missing cached sources, include the project sources from the same closed snapshot in the private backup under `extensions/<folder-name>` before converting. If two sources need the same folder, stop. The converter cannot combine them. Keep the original home and project folders inaccessible throughout the trial. A reachable project folder can register the same extension again and prevent reversal.

From the repository root with development dependencies installed, give the converter absolute paths. Each output must be new and its parent must exist.

```sh
bun run --cwd packages/pst-api db:convert upgrade /private/closed-backup /private/upgrade
```

Only the printed `ready` home is usable. Keep it at the published path because upload and installed extension paths refer to it. Run the isolated command above with `trial` set to that path only in a sandbox that cannot reach the original home, external repositories, accounts or relay. Repository paths, credentials and sync identities still refer to the original resources. The tool does not clone workspaces or disconnect accounts. Backups with external extensions, missing or mismatched extension source hashes, symbolic links, unsupported hard links, missing required assets or uncheckpointed changes can be refused.

If conversion stops or runs out of space, retain the input, discard only the private incomplete output and retry to a new directory. To reverse later SQLite edits, stop the trial, make a clean full backup of it and run the reverse conversion into a new directory.

```sh
bun run --cwd packages/pst-api db:convert rollback /private/closed-sqlite-backup /private/reverse
```

Validate the resulting `ready` home with the previous PGlite build in the same isolation. Restoring the original backup alone omits edits made after conversion. PS-1691 tracks remaining qualification on real full homes, live sync and desktop performance.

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

## Binary data in SQLite

| Columns | Content |
| --- | --- |
| `log_entries.entry`, `log_entries.envelope` | Immutable log entry and delivery envelope |
| `operations.envelope`, `operations.admission` | Pending save and admission data |
| `owners.receipt_root` | Root of the receipt index |
| `records.base` | Confirmed state while a pending save touches the record |

Document content and recovery copies live in the file stores. The database holds their references.
