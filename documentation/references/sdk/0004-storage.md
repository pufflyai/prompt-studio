# Grouped storage

Save related records together and read the sync state of each save.

## SQLite pilot for extension API 0.7 (unreleased)

The pilot uses [Records](../../../packages/pst-api-contracts/src/extension-kernel/types/storage-items.ts).
Declare `storage.kinds`, then use `ctx.storage.records.get(id)`, `query({ kind, limit })`
and `commit({ operationId, edits })`. Each edit supplies its own `kind` and `id`.
For a conditional edit, pass the read's `at` as `observed` with `conditional: true`.
Check for a refused outcome before publishing a change.

For a window, declare an index with the equality fields followed by the single
sort field. The host breaks ties by record ID. A query ordered by `status` alone
cannot use an index on `status, rank` because `rank` separates equal statuses
from that tie-breaker. Filter by `status` and order by `rank`, or declare an
index for `status` alone. Load collaborative text through the selected rows.
Filtering or ordering on text or its parent object requires an exact record ID.

`records.count({ kind, groupBy })` returns up to 1,000 distinct keys. A larger
result fails in full. Narrow the filter or use a paged query for individual IDs.
Outstanding reads, writes and subscriptions share capacity across invocations of
one extension in a project. If a call returns `records_busy`, let outstanding
work finish and close unused subscriptions and read models before retrying.

For a numbered resource, [allocate the number and record together](0002-resources.md#resource-identities).
To attach resource links, declare a `refs` field on the storage kind, for example
`{ refs: "links" }`. Create the items before calling `ctx.resources.addAnchors`.
When linking a session or workspace to an item, the item holds the reference.

When a local action depends on other records, pass `localGuards` on the commit.
Each entry supplies the record's `id` and the `at` token from its read. Use `at: null`
to require absence. Any change to a guarded record can refuse the whole operation.
Unrelated writes leave the guard valid. Session submission accepts the same read
token in `precondition.revision`. Read again after restart or observation expiry.
These checks run on the admitting device. Concurrent remote changes still follow
the ordinary sync rules.

The offline upgrade preserves complete project addresses. Import these helpers
from `@pstdio/sdk/data` when looking up existing records by key.

| Previous address | ID for the Records API |
| --- | --- |
| Project key or `records.id(key)` | `projectRecordId(ctx.projectId, key)` |
| Collection item | `projectCollectionItemId(ctx.projectId, collection, itemId)` |
| Item moved to a project key | `projectRecordId(ctx.projectId, keyPrefix + itemId)` |

By default each collection becomes a kind with the same name. To import a
collection such as `examples:notes` whose name includes a colon, declare
`notes: { upgrade: { collection: "examples:notes" } }` in `storage.kinds`.
Query the `notes` kind and keep using the original collection name when
building item IDs. Each source collection can have only one target kind.

An unmoved collection keeps the item under `record.value.value` alongside its
`sortOrder`. A project key with an object payload exposes it as `record.value`.
For a scalar or array, read `record.value.value`. Previous shared maps arrive as
ordinary fields under `record.value.$legacyMap`. If a record held both a map and
an ordinary value, use the saved migration version to decide which fields to keep.
The importer stops on a conflicting `$legacyMap` field.

The SQLite pilot stores verified collaborative text and attachment bytes in files.
SQLite keeps references and structured metadata. The 256 KiB per record and
4 MiB per commit budgets apply to structured data. A string without matching
collaborative text state counts toward those budgets. See the [pilot setup](../../../packages/pst-db/README.md)
and [Records tests](../extensions/0005-webview-and-storage-api.md#records-tests-07-unreleased).

For editable UTF-8 attachments, declare `document: { text: ["/text"] }` in
`storage.kinds`. A text source with `kind: "blob"` must return the entire
file content, its file ID and a stable identity for that attachment. Keep
the identity across renames. The host checks ownership and compares the
file and collaborative text with the last saved copy. If both changed
independently, it preserves both copies and reports a conflict.

The remaining sections describe the earlier API through 0.6.

## Availability

`ctx.storage.records`, `ctx.storage.assets`, `ctx.storage.migrate`, and `ctx.storage.readLegacy` are on `main` and in `0.44.0-nightly` builds. They ship in the release after 0.43.x. `@pstdio/sdk` 0.43.1 and the 0.43.1 app do not have them. In 0.43.1, `get`, `set`, `delete`, and `collection` are the supported storage methods and are not deprecated.

An extension that uses these methods needs a Prompt Studio app from that release. Updating `@pstdio/sdk` alone gives you the types but not the host methods. See [App, SDK, and extension API versions](../extensions/0014-api-versioning.md#app-sdk-and-extension-api-versions).

The outcome `state` field, optional `expectedRevision`, and the deprecation of the conflict members are on `main`. They ship in the release after 0.44.0. On 0.44.0, read `status` and pass `expectedRevision` on every edit.

## Ownership and durability

`ctx.storage.records` belongs to the current extension and workbench. The host
chooses that owner. `records.id(key)` creates a stable complete address in the
selected storage scope. `storage.scope({ type: "project" })` returns to the project
scope. All record methods use complete addresses and cover the entire owner.
One group can include records from several scopes.

A local save persists the complete operation in the database before returning.
Current query rows overlay immutable pending saves on canonical ordered records.
A durable transaction publishes affected rows, indexes, outcomes and the cursor
together. Declared text history and encrypted receipt pages stay internal to the host.

These methods support local-only workbenches. They do not configure a production
relay or create an account. The internal relay adapter is for host integration;
an extension cannot manufacture an acceptance checkpoint.

## Methods

### IDs, positions and migration identity

These additive APIs are on `main` and ship in the release after 0.44.0.
The [storage declarations](../../../packages/pst-api-contracts/src/extension-kernel/types/storage.ts)
define their exact types.

| Method | Result |
| --- | --- |
| `storage.ids.create(prefix?)` | A random UUIDv7. An optional prefix selects a lossless, case-sensitive 22-character Base62 body; omitting it returns a canonical UUID. |
| `storage.positions.between(before?, after?)` | A unique position strictly between the supplied neighbours. Omit either end, or both for a first position. |
| `storage.migrate(version, run)` | Runs `run(previousVersion, migration)` once for a scope version. Existing one-argument callbacks remain supported. |
| `migration.id(key, prefix?)` | A UUIDv8 derived from the extension, workbench, scope, target migration version and stable source key. The optional prefix selects the same compact format. |
| `migration.position(rank, key)` | A deterministic initial position for a zero-based nonnegative safe integer rank and stable unique item key. The key separates equal ranks from different offline source lists. Sort source items by stable data before assigning ranks. Use `storage.positions.between` for later insertions and moves. |

`storage.ids.create("tk")` returns `tk_` followed by 22 Base62 characters, retaining
all 128 UUID bits. Prefixes match `[a-z][a-z0-9]{0,15}`; an empty string is invalid.
Without a prefix, both helpers keep canonical UUID output. Keep existing IDs
unchanged. Compact IDs require exact, case-sensitive lookup and binary ordering;
do not lowercase them or use locale sorting. The alphabet is
`0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz`.

Random IDs sort by encoded millisecond only within the same prefix when timestamps
increase. There is no same-millisecond, clock-rollback or cross-device chronological
guarantee. Migration IDs have no time order. The prefix affects only their encoding;
keep it fixed for every device and retry of a migration. It does not establish
resource ownership. Numbered resources use the same generator through
`resources.allocate({ kind, idPrefix? })`; see [Resource identities](0002-resources.md#resource-identities).

Compare positions with ordinary string comparison (`<`, `>`, or default string
`sort()`), never `localeCompare`. Positions from `between` include device identity
and a random suffix. Concurrent positions remain distinct and divisible without
rebalancing. Store one position per stable item record so concurrent moves merge
to one item. See [Create records and arrange items](../../guides/sdk/0003-storage.md#create-records-and-arrange-items).

### Records

The [public declarations](../../../packages/pst-api-contracts/src/extension-kernel/types/storage-records.ts)
define the exact types exported by `@pstdio/sdk/extensions`.

| Method | Result |
| --- | --- |
| `id(key)` | Complete opaque record address for a key in the selected storage scope. |
| `read(recordId)` | Value, shared content, asset, deletion state, existence, and opaque revision. |
| `list()` | The owner's current saved records across scopes, excluding tombstones. |
| `defineIndexes(definitions)` | Explicitly install or upgrade the owner's deterministic field/index definitions. |
| `query({ index, where?, fields?, limit?, cursor?, offset?, revision? })` | A bounded selected page with its revision and nullable cursor. |
| `aggregate({ index, where?, groupBy? })` | A count and optional grouped counts at one revision. |
| `readMany(recordIds)` | Up to 100 complete records in input order, including missing records and tombstones. |
| `commit({ operationId, edits })` | Durable outcome for the entire group. `expectedRevision` on an edit is optional. |
| `outcome(operationId)` | The current outcome with its sync `state`, or `undefined` for an unknown operation. |

`conflicts()`, `inspect(conflictId)`, `resolve(proposal)` and the `branch` argument of
`read` are deprecated. See [Deprecated conflict members](#deprecated-conflict-members).

Keep complete record addresses from reads unchanged. Do not strip them to local keys.
Keep revisions opaque. A revision belongs to one record and owner. An edit without
`expectedRevision` applies its changed paths in relay order. Pass `observedRevision`
to derive a replacement from an earlier read without making it conditional. An edit
with `expectedRevision` refuses the whole group if an overlapping path or lifetime
changed before admission, including ABA. Independent siblings remain compatible. Do not replace an earlier caller's revision
with a later read. A missing record has
`exists: false`; deletion retains a tombstone with `exists: true` and
`deleted: true`.

An operation ID is unique within the extension and workbench. Retrying the same ID
requires the same request, including revisions and edit order. Changed content is
rejected. Read the stored outcome after an uncertain response; do not rerun the
extension command.

### Indexed queries

The query and batch methods are additive APIs on `main`, planned for 0.46.
They require an updated host as well as SDK types. Existing `list()` still returns
the complete list; it does not become a paged response.

Declare query fields, filters and ordering in `defineExtension({ storageIndexes: [...] })`.
The host registers these local query definitions before publishing commands. Both
`storageIndexes` and `records.defineIndexes` retain their existing SDK names.
They save metadata and may backfill derived values. The host owns physical database
indexes. Each device needs the query definitions even if it has already received
the synced `storage.migrate` version. Memory fixtures accept `createMemoryStorage({ indexes })`.

The host accepts all query definitions for a runtime in one database transaction.
If any extension's installation fails, the previous runtime keeps its definitions.
If a newer source arrives after acceptance, the accepted candidate owns those
definitions while the host retries the newer load; a failed retry falls back to
that matching candidate rather than the earlier handlers.

Each definition names fields by paths within `record.value` (`path: []` selects the complete value), optional leading
`equality` fields and a default `orderBy`. Field types are `string`, `number`,
`boolean`, `array` (strings only), and `object` (JSON objects only). Timestamps use consistently formatted strings.
Selectable fields are not implicitly equality keys. Omitted `equality` means none.
An optional complete-address `prefix` restricts the index to a namespace or
collection. Record methods otherwise cover the whole extension owner across scopes.
The host supplies the owner; callers cannot query another extension or workbench.

For an existing collection, set `collection` on its index definition. Its field
paths are relative to the collection item. The host resolves addresses in the
selected storage scope, keeping other collections and scopes out of the index.
Declare these in `storageIndexes` so they are available to the first command. Do not parse opaque record addresses.
This addition requires extension API 0.4.2 and a matching SDK build.

For records saved at `records.id(keyPrefix + key)`, such as a collection moved with
`migration.moveCollection`, set `keyPrefix` instead. Field paths are relative to the
record value, and the host resolves the prefix in the selected storage scope, so a
manifest can declare it without knowing the project ID. `keyPrefix` cannot be combined
with `collection` or `prefix`. It requires extension API 0.5.0.

During a collection migration, a collection index can also set `movedToKeyPrefix` to the migration’s destination prefix. The host pages both locations in the same order and reads a live collection item first when its destination is occupied. Older hosts read the collection portion of this declaration.

`readCollectionRecords` reads up to 100 opaque addresses from a query page and
returns collection values in request order, with `undefined` for missing or
deleted rows. It requires an SDK build that exports this helper.

```ts
import { readCollectionRecords } from "@pstdio/sdk/data";
import type { StorageRecordIndex } from "@pstdio/sdk/extensions";

const index: StorageRecordIndex = {
  name: "requests-by-ticket",
  collection: "requests",
  fields: { ticketId: { path: ["ticketId"], type: "string" } },
  equality: ["ticketId"],
};
await ctx.storage.records.defineIndexes([index]);
const page = await ctx.storage.records.query({
  index: index.name,
  where: { field: "ticketId", op: "eq", value: ticketId },
  fields: [],
  limit: 100,
});
const values = await readCollectionRecords(ctx.storage, page.records.map(({ recordId }) => recordId));
```

Use `alternateOrders` to declare supported page sorts and `countBy` for up to four low-cardinality derived scalar fields. The shared store computes counts from the current projection at the query revision. Additional sort and count declarations can use the existing database schema.

`readCollectionPage(ctx.storage, selection)` from `@pstdio/sdk/data` combines a
bounded indexed page with global view counts. Declare `index`, selected `fields`,
the complete filter as `where`, optional `search` and collapsed-group exclusion
as `visible`, and the requested `orderBy`. Pass the renderer's `page` request;
omitting it selects 100 projections. Hydrate only those addresses afterward.

The result contains `records` and renderer `page` metadata. `total` counts the
filter before search; `filteredTotal` includes search and collapsed-group
exclusions. Up to two `groups: [{ field, indexField }]` describe global group
counts before exclusions, with at most 500 combinations. Counts and selected rows
must share a revision; concurrent edits or installed index-definition changes
fail visibly and the view restarts. Revisions are opaque, not record counters.
Nonempty search or collapsed groups require their translated predicate. This
helper does not translate field-specific display semantics or silently discard
unsupported controls. Declare those mappings in the provider before calling it.

For bulk field changes, `patchCollectionRecords(ctx.storage, page.records, fields)`
saves 1–100 selected collection rows in one bounded operation. It changes only
the named top-level fields and escapes field names as literal JSON pointer keys.
It returns `null` if any selected revision changed or disappeared: query the
original selection again before retrying. Inspect an accepted save's state before
continuing. Do not replace complete records from an earlier query snapshot.

The lower-level `records.commitIfCurrent(group)` takes 1–100 distinct existing
record edits, each with `expectedRevision`. It checks all observations under the
local owner lock before saving anything. Accepted field edits merge with later
unrelated edits; a delete/recreate lifetime remains fenced. Reuse an operation ID
only with the identical request. These additions require extension API 0.4.2.

Predicates use `{ field, op, value }`, nested `{ all: [...] }`, `{ any: [...] }`,
or `{ not: predicate }`. Negation is the boolean complement, including for missing
and null fields: negating a failed comparison matches those records.
Supported comparisons are `eq`, `ne`, `gt`, `gte`, `lt`, `lte`, `in` and `notIn`.
`contains` tests exact string-array membership or a case-insensitive literal string
substring. `equalsIgnoreCase` compares a string field with a complete string value.
Both string operations use JavaScript's locale-independent `toLowerCase` rule.
Case-insensitive equality does not match missing or null values; `eq` and `ne`
retain their exact comparison semantics. Negate `contains` or `equalsIgnoreCase`
to express negative text filters. `%` and `_` have no wildcard meaning.
`empty`, `notEmpty`, `exists` and
`missing` do not take a value. Empty means missing, null, empty string or empty
array. Equality and grouping combine missing with null; existence predicates
distinguish them. Values with a different declared type are treated as missing.
Ordering predicates reject arrays. `contains` rejects number and boolean fields.

`textContains` searches the JavaScript `String(value)` form of a declared string,
finite number, or boolean field, using locale-independent lowercase and a literal
string needle. It does not match missing, null, or incorrectly typed values.
Numeric text preserves JavaScript's decimal and exponent spelling, including
`1e-7` and `1e+21`; it does not use a database locale or cast through another
floating-point representation. This is scalar text, not a cell formatter: date
labels, custom display labels, and diff summaries need their provider's matching
rules. `contains` keeps its existing string and string-array behavior.

On unreleased API 0.5.0, `overlaps` tests whether a string-array field contains any
requested member, and `containsAll` tests every requested member. Duplicates do
not change membership. Missing and null arrays fail both predicates; negation
includes those records. Both predicates accept one string array, so a large
selection does not need a separate predicate branch per option.

`query.textOrder: { field, locale }` applies numeric, case- and accent-insensitive
viewer ordering to one sorted string projection. Other keys and record IDs keep
their stable order. It is query-local and participates in cursor identity.
Strings containing NUL or unpaired UTF-16 surrogates retain their original value
and use a separate binary-ordered partition after valid text in ascending order
(before it in descending order). Missing values remain last. Top-value label ties
use the same fallback, so these strings cannot break a whole view.

`query.dependencyOrder: { idField, dependenciesField }` selects at most 100 rows
in stable first-ready order within the query's `where` selection. Dependencies
outside that selection are satisfied; cycles select the next sorted row. This
mode accepts neither cursors nor offsets. Consume a bounded batch, then query the
remaining records after saving it. Graph metadata stays inside the database.

`aggregate.statistics` requests up to 16 named scalar summaries: `unique`,
`histogram` (1–100 bins), or `top-values` (1–100 values, plus an Other remainder).
Results share the aggregate revision. Empty values are excluded. Histograms use
equal-width decimal intervals, with the maximum in the last bin. Only bounded
summaries cross the database boundary; resource bodies are not selected.

`hasKey` matches a key in a declared `object` field, including keys whose value is
false or null. Arrays and strings do not match. It accepts one string key and
uses the index's object membership projection.

`fields` selects declared field names. Each result has `recordId`, the record's
content `revision`, and a `fields` object; it does not include the complete body,
asset or shared content. Unset selected fields are null. Omit `fields` to select
all declared fields. Use `readMany` when complete selected records are needed.

The page limit defaults to 100 and accepts up to 500. The host exposes these
bounds as `storageLimits.queryLimit` and `storageLimits.queryDefaultLimit`.
Unreleased API 0.5.0 also accepts `limit: 0` for a revision-only check: it validates
the index, fields, predicate, revision and cursor, then returns no records and a
null cursor without selecting resource rows. SQL filters and sorts before the
limit and field materialization. Sorting uses the definition's order, with nulls
last in either direction and a final ascending complete-record-ID tie breaker.
Strings use Unicode code point order, independent of locale. Equality keys use
digests with full-value rechecking. Long-string ordering uses bounded prefixes
and complete comparisons within ties; large equal-prefix groups can still scan
or sort many rows. See [the temporary index limitation](../../adrs/0089-temporary-bounded-query-index-keys.md).
Store the returned opaque cursor unchanged. It binds the owner, index definition,
filter, field selection and owner revision. A changed revision rejects the cursor;
restart at page one instead of combining results from different revisions. Counts
and pages each report their revision so a caller can compare them.

The database maintains only records affected by local commits or received merges,
including named nested types. A normal query, aggregate or batch read uses the
durable projection and does not hydrate the owner's Yjs document. The memory test
API follows the same query behavior with its in-memory data. This read contract
does not establish the separate cold-save and synchronization performance targets.

The host checks that the projection revision matches the authoritative document.
If an older host changes that document without maintaining the projection, reads
and writes fail with an out-of-date projection error. Installing the same index
definitions again explicitly rebuilds the projection. This repair is atomic: a
failed rebuild leaves source records and operation identities intact, and the next
installation can retry it. Normal reads never perform this backfill.

### Bounded selection across relationships

The following additions require the host and SDK containing the PS-236 query
support. Their presence in documentation does not imply that support has shipped.

`records.query` accepts an `orderBy` override of at most eight declared scalar
fields. The database sorts the matching set before selecting the page. An empty
order uses record ID alone. Every order ends with record ID as a stable tie breaker;
changing order, index definitions, selection or owner revision invalidates a cursor.

An `exists` predicate selects records with a matching related row. Both indexes
belong to the calling extension and workbench. The related index's prefix and typed
fields still apply. Null or missing join keys do not match. Several matching
related rows select the source once; no related record bodies enter the result.
Negation and nesting can describe unanswered requests without reading all requests.
Join fields use equality by default. `op: "contains"` joins a source string-array
field to a related string; `op: "containedBy"` joins a source string to a related
string-array field. These select prerequisites or dependents without reading each
candidate. Missing/null endpoints never match, including membership joins.

Declarative expressions also provide `flatten` with one array argument. It flattens
one level in source order, preserves scalar members, and returns missing for a
non-array source. Combine nested `map` expressions with `flatten` and a string
filter to maintain a relationship-ID projection from nested revision or history
data. Membership checks can then use that projection without loading the history.

```ts
const page = await ctx.storage.records.query({
  index: "items",
  where: { exists: {
    index: "requests",
    on: [{ sourceField: "id", relatedField: "itemId" }],
    where: { not: { exists: {
      index: "answers",
      on: [{ sourceField: "id", relatedField: "requestId" }],
    } } },
  } },
  orderBy: [{ field: "updated", direction: "desc" }],
  fields: ["id", "title"],
  limit: 100,
});
```

Predicates allow at most sixteen related indexes, eight join fields per relation,
eight levels and 256 nodes. Declare related equality keys so correlation can use
their indexes. These limits bound the request and materialized results; arbitrary
filtering, sorting and aggregates can still require database work across a set.

`records.aggregate` accepts up to sixteen named numeric `metrics`, each with
`{ operation: "sum" | "min" | "max", field }`. Missing, null and incorrectly typed
values do not contribute. Sums use exact decimal arithmetic over saved JSON numbers
and round once to a JavaScript number; a result outside the finite number range
fails visibly. Empty sums are zero; empty minimum and maximum are null.
`groupBy` can name one field or up to eight fields. Multi-field group values are
arrays in the requested field order. Overall and per-group metrics cover the full
matching selection rather than the current page.

`groupLimit` bounds a grouped response to 1–500 groups. An oversized result fails;
it is never silently truncated. Numeric and multi-field grouping default to 500.
The existing count-only, single-field aggregate retains its public behavior when
no limit is supplied; bounded view providers must supply a limit for that form.

### Titles derived from canonical Markdown

A string field may declare
`derive: { kind: "markdownTitle", fallbackPath?: string[], empty?: string }`.
Its `path` selects canonical Markdown; a missing or empty source uses the optional
fallback path. Nonempty Markdown yields its first visible text, stripping inline
markup and skipping fenced code and image-only lines. `empty` supplies the result
when that nonempty Markdown contains no visible text. Both paths are relative to
the record value, or to the item when the index declares a collection.

Index installation computes these values in bounded pages. Ordinary record and
native-text edits update them in the same transaction as the canonical projection;
querying never scans bodies to rebuild them. These derived values live in the local record projection. Point reads keep their original value.
The public `deriveMarkdownTitle(content, empty?)` helper uses the same text rules.

### Resolved selection fields

Choice properties may retain legacy scalar/array values while independent edits
merge through `StorageSelection`. `resolveSelectedValues(legacy, selection?)`
returns the canonical selected IDs without discarding concurrent choices. A
`single` selection has `value`; a `multi` selection may retain `value` and
`replacedValue` from conversion. `options` stores individual booleans, including
false for removals. A single conversion's `replacedOptions` records the option
writes it consumed, so a later independent change stays visible. Base value order
is retained; concurrently added option keys use deterministic UTF-16 order.

An index can select these resolved values directly:

```ts
const fields = {
  priority: {
    path: ["tags", "priority"],
    type: "string",
    derive: {
      kind: "selection",
      selectionPath: ["tagSelections", "priority"],
      knownValues: ["high", "medium", "low"],
    },
  },
};
```

Both paths are relative to the canonical record or collection item. An array
field exposes all resolved choices; a string field exposes the first. Optional
`knownValues` removes IDs that are no longer declared, matching displayed option
properties. Use the same resolver for point reads and indexed views. Ordinary
edits update the local query projection in their commit transaction. Changing an
unrelated index field does not reread bodies; changed derived definitions rebuild
only their affected old/new prefixes and retain other indexes' query values.

## Edits and outcomes

A record can hold JSON in `value`, one shared primitive, an immutable asset
reference, and deletion state. A group contains at most one edit per record.

Plain JSON preserves string values and object keys, including NUL and lone
UTF-16 surrogates, across memory, indexed and reopened reads. Declared collaborative
text uses Yjs character history and its UTF-8 serialization; keep valid Unicode
text when editing those fields. Revisions remain opaque.

| Edit field | Behavior |
| --- | --- |
| `replace` | Derive changed JSON paths from `observedRevision`, `expectedRevision`, or the current local baseline. Arrays and undeclared strings are whole leaves. |
| `set`, `unset` | Set a JSON Pointer to a value, or remove the named pointers. |
| `observedRevision` | Replacement baseline; does not make the save conditional. |
| `expectedRevision` | Conditional baseline for the entire atomic group. |
| `text` | Insert/delete edits by JSON Pointer for declared text fields. |
| `shared` | Deprecated explicit shared primitive compatibility; use ordinary fields or declared text. |
| `asset` | Select a complete immutable asset reference, or `null` to clear it. |
| `deleted` | Save a tombstone, or restore a deleted record. |

Shared operations are `text.insert`, `text.delete`, `list.insert`, `list.delete`,
`map.set`, and `map.delete`. Text and list positions refer to the content the edit
applies to; later operations in one edit see earlier operations from that edit.
Explicit shared text still merges typing. Shared maps compile to ordinary changed
keys; a shared list is a whole ordered value. Migrate sets to object keys and
hand-arranged lists to stable records with positions. An established shared
primitive does not silently change kind.

Every outcome has the `operationId` and a sync `state`:

| State | Meaning |
| --- | --- |
| `saved-locally` | The complete group is durable on this device. In a project that does not sync, this is final. |
| `waiting-to-sync` | The group is durable on this device and waits to reach the relay. `reason` says why. |
| `synced` | The exact ordered outcome accepted the group. |
| `refused` | An earlier overlapping write or rejected dependency prevented the whole group from applying. |
| `offline` | The group is durable on this device, and the device cannot reach the relay. |
| `needs-attention` | The group is kept on this device but not applied. It needs attention before it can apply or sync. |

Call `outcome(operationId)` again to wait until a save has synced. `synced` does not
mean every device has downloaded the work or its bytes. Required asset bytes must be
complete before a group can sync any member. Use
[`storage.assets`](../../guides/sdk/0002-assets.md) to stage and read those bytes.

Today no save reports `offline`. Cloud projects report it once they sync through the
relay.

## Declared text and append-only logs

These APIs require API 0.4 and a matching SDK and host. Declare only fields people
edit together; ordinary titles, settings and arrays remain ordered values:

```ts
export default defineExtension({
  storage: {
    records: { text: [{ prefix: "note:", fields: ["/description"] }] },
    logs: [{ name: "runs", writer: "project", keep: { days: 30 } }],
  },
});

await ctx.storage.records.commit({
  operationId: ctx.storage.ids.create(),
  edits: [{ recordId: "note:one", set: { "/title": "Release checklist" } }],
});
await ctx.storage.text("note:one", "/description").edit([
  { kind: "text.insert", index: 0, text: "A shared observation. " },
]);
await ctx.storage.log("runs").append({ result: "passed" }, { id: runId });
const newest = await ctx.storage.log("runs").read({ newest: true, limit: 50 });
```

Prefixes match complete record addresses, across scopes. JSON Pointers escape
`/` as `~1` and `~` as `~0`. A text-only facade needs a declared field; record
commits may group text with plain values and one condition. A rejected group's
text cannot return through a native editor delta or full snapshot: affected editor
work stays in private recovery, and a fresh admission starts at canonical history.
Removing a field retires its text history; adding it again starts fresh history.

Logs accept project or device mode. Each device writes only its own device stream;
the logical device log merges streams for reading. Append IDs are immutable: an
identical retry is idempotent and changed content under the same ID is refused.
Reads return entries and opaque cursors. Follow releases subscriptions when its
signal is cancelled. The optional keep.days retention removes expired
payloads through page metadata before fetching their encrypted bodies. A new device loads
only requested pages. Log values do not change the 256 KiB record or 4 MiB record
group limits; keep structured records small and use files for file content.

## Size limits

Records hold small structured data. From extension API 0.3, planned for 0.46, the
host refuses a save that is over either limit:

| Limit | Size | What counts |
| --- | --- | --- |
| `storageLimits.recordBytes` | 256 KiB | UTF-8 bytes of `JSON.stringify({ value, shared })` for one saved record. Asset references do not count. |
| `storageLimits.commitBytes` | 4 MiB | The sum of those sizes for every record in one `commit`, one collection write, or one `set`. |

The size is measured on the record as the save leaves it. A text edit is measured
with the text it adds to, and a deleted record counts as zero. The whole group fails,
and nothing in it is written. Deleting a record is never refused.

The error has `code: "storage_limit_exceeded"` and a `data` object with `limit`
(`"record"` or `"commit"`), the `recordId` for a record, `bytes`, and `maxBytes`.
Its message names the record, its size and the limit. Check it with
`isStorageLimitError(error)` from `@pstdio/sdk/extensions`. The check works across
bundles and through the webview bridge.

The persistent host and `createMemoryStorage` from `@pstdio/sdk/testing` apply the
same limits. Records merged from another device are not refused, so a record can go
over the limit when two devices add to it at the same time. The next local save of
that record must bring it back under the limit.

Store large content as a file and keep its ID or path in the record:
`ctx.storage.files` or the files of a resource scope, `ctx.extensionFiles`, or an
artifact mount. See [Keep records small](../../guides/sdk/0003-storage.md#keep-records-small).

## Deprecated conflict members

Edits from several devices are moving to automatic merging, so there are no
conflicts to inspect. These members are deprecated and are removed together in the next
breaking release:

| Deprecated | Replacement |
| --- | --- |
| `records.conflicts()` | None. `outcome(operationId)` reports a save that needs attention. |
| `records.inspect(conflictId)` | None. |
| `records.resolve(proposal)` | Save the chosen values with `commit`. |
| `records.read(recordId, branch)` | `read(recordId)`. |
| Outcome `status`, with `checkpoint`, `conflictId` and `conflictRevision` | Outcome `state`. |
| `StorageConflict`, `StorageConflictInspection`, `StorageResolution` | None. |

The signatures remain available for compatibility: conflicts is empty, inspection
and resolution have no retained branch to select, and the deprecated branch input
does not create another record view. A refused conditional save is reported through
`outcome(operationId).state`, and its exact decision survives compaction and restore.
Save a new operation to express a new choice. Do not reuse an old ID with changed
content or revisions.

## Deprecated structured storage

`get`, `set`, `delete`, and collection replacement methods remain supported.
Their replacements are `records.read` and `records.commit` calls. These
old calls now use the same durable owner. Existing KV and collection rows are
imported and removed atomically on first access; there is no second writable copy.

KV keys correspond to `records.id(key)` in the same storage scope. Legacy `set` observes
the latest local value inside the owner transaction and replaces it. It has no
caller-provided revision and does not protect an earlier read-modify-write.
Collection `update`, `createIfAbsent`, and `deleteIfValue` keep their local atomic
conditions. Their boolean result is not a distributed lease. Locally accepted
ordinary replacements merge their changed JSON paths in relay order, including
when incidental timestamps overlap. They still require the observed record
lifetime: a save from before deletion cannot modify a recreated record. Explicit
`records.commit` conditions keep their written-path and lifetime checks.

Legacy collections retain their own names and ordering until the extension moves
them. Move a collection to domain record IDs with `migration.moveCollection` inside
`storage.migrate`; see [data migrations](../extensions/0018-data-migrations.md#move-a-collection-to-records).
Do not change stored data formats merely by renaming method calls. Blob files and
collection attachments also keep their existing contract; asset references are a
separate contract.

## Asset collection

A supporting host and SDK expose optional `storage.assets.collect({ cursor?, limit? })`.
Check that `collect` exists before calling it on an older host. This additive method
is on the development branch and requires the host and SDK release containing it.
Each response has `examined`, `removed`, and `nextCursor`. Check `blocked` first,
then continue with a non-null cursor. The default limit is 50, with an accepted
range of 1 through 100.
An unfinished reachability scan can return a continuation with zero examined
candidates. A save during the scan can restart its proof before any bytes are removed.
The host retains transfers and versions younger than 24 hours, current records,
pending publication references and recovery points.

`blocked: "active_transfers"` means the owner's staging work is still active.
`blocked: "unverified_sync_roots"` means Cloud membership or retained checkpoint or
receipt roots prevent a complete local proof. `blocked: "unverified_recovery_roots"`
means a retained recovery snapshot exceeded the scan limit. A blocked response
reclaims zero bytes. Even when its cursor is null, the cleanup pass is incomplete.
Restart a later pass without a cursor once the condition is resolved.
Unreadable local record, pending-save, or recovery content rejects the call before
any version on that page is removed. Successful collection on a local owner does
not qualify physical retention bounds for Cloud owners.

See the [asset guide](../../guides/sdk/0002-assets.md#reclaim-unreachable-assets).

## Test storage

`createMemoryStorage({ kv?, collections? })` from `@pstdio/sdk/testing` uses the
same record rules. Seeds are ready before the first read. Each
instance has an isolated owner. It is an in-memory test adapter and provides no
relay acknowledgment. Real database tests cover durable process restart. In
`@pstdio/sdk` 0.43.1, `createMemoryStorage()` takes no options and has no records.

The optional `workbenchId`, `extensionId`, and `deviceId` settings let tests use the
same logical owner on different devices. Without them, each store has a random
workbench and device ID and uses `test-extension` as its extension ID.

See the [save workflow](../../guides/sdk/0003-storage.md) for examples.

### Direct page navigation

`query` accepts a nonnegative integer `offset` for direct table page jumps. Supply
the previous page's `revision` to reject a jump after the owner changes. Use either
a nonzero offset or a cursor, never both. Cursor continuation remains the preferred
path for adjacent pages. Deep offsets still traverse skipped index entries inside
the database; they do not read skipped record bodies or hydrate the owner document.

## Guard existing collection edits

For existing collection data, the additive `collection.read(id)` returns the value
and its opaque revision together. `collection.updateIfUnchanged(id, revision, value)`
compares that revision and writes under one owner lock. It returns `false` without
writing when the item changed or was deleted. Re-read and recompute the intended
change when another edit wins. Reads and conditional writes keep the existing
owner, scope and publication permissions.

These methods require the host and SDK release containing this addition.
A newer SDK alone does not add them to an older host.
New data should use the records API. Existing collection methods keep their prior
behavior; an ordinary `put` or `update` does not check an earlier caller's read.

Before an incremental data upgrade outside a once-only `storage.migrate` callback,
check `await storage.canMigrate()`. It returns false for a private override when
the synced extension owns migrations, or a published extension's Cloud membership is unknown.
This is a fresh policy read, not a stored flag. Ordinary edits still use the
existing publication write permissions.

## Private device data

The unreleased `ctx.storage.private` text store keeps extension-owned private data outside synced project records and recovery. Conversion seals writes and requires verified owner settlement even when the extension is absent. Read the [private storage and conversion contract](../extensions/0031-private-project-data.md) before adoption. Method presence does not qualify an older host, a production install, or Agents `USER.md`.

*Updated at: 2026-12-21*
