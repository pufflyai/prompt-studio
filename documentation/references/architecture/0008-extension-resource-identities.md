# Extension resource identities

Extensions declare an optional prefix on `defineResourceKind`. A literal prefix such as `RP` belongs to that extension and kind. `projectPrefix()` uses the project's stable shorthand. Prefixes contain uppercase letters and digits, start with a letter, and have at most 16 characters. `WS` is reserved for host workspaces.

## PGlite allocation

`ctx.resources.allocate({ kind: "ticket" })` returns a fresh UUID and a shorthand. The host stores one sequence per project, stable extension package ID, and local kind. A database upsert keeps the local allocation floor and reserves prefix ownership. Core stores identities and number history in its own Yjs document per project. Failed domain writes may leave gaps. Deleting domain data or uninstalling an extension never resets the sequence. The extension stores its own data and may use external storage.

Normalization reports duplicate literal or project-derived declarations. Project enablement rejects those conflicts. A database unique constraint on project and prefix also rejects a literal that collides with a project-derived prefix. The error names both owners. Existing kinds without prefixes remain valid but cannot allocate identities.

`ResourceRef.shorthand` carries display identity alongside the UUID. It is a display snapshot. Extensions adopting the core number API read the current number rather than persisting their own copy. Planner and Reports adoption is separate.

The allocator accepts `idPrefix`, such as
`ctx.resources.allocate({ kind: "ticket", idPrefix: "tk" })`. It uses the shared
storage ID generator to encode a UUIDv7 losslessly as `tk_` plus 22 case-sensitive
Base62 characters. Calls without `idPrefix` keep canonical UUID text, and existing
IDs are never rewritten. This optional label is independent of the declared
uppercase shorthand prefix. The core resource allocator remains the owner of
number allocation; extensions keep the returned ID instead of generating another.
See [Resource identities](../sdk/0002-resources.md#resource-identities).

## Shared SDK helpers

Import in-memory storage, repository files, resource allocators, and command contexts from `@pstdio/sdk/testing`. Command fixtures pass a prefix map for declared kinds. Import frontmatter quoting and replacement, name resolution, and safe draft layouts from `@pstdio/sdk/data`. Domain schemas and commands stay in the extension.

Publish SDK and host APIs before adopting them in separately released extensions.

## SQLite pilot for extension API 0.7

The project space holds the extension record, its public number and a counter for
each prefix. A single save creates the initial record and its number. An operation
ID identifies a particular allocation request, including the order of its items.

When offline devices assign the same number, the first allocation in relay order
keeps it. The next allocation gets the next available number. All devices keep the displaced number as an alias. A device that
showed that number publishes `resourceEvents.renumbered`
after the corrected number is durable. A new device downloading existing aliases
has no previous number to refresh.

On a local project, deleting an extension's data retires its number associations
and keeps the next number for each prefix. A later installation cannot reuse a
retired number. Links from other owners still prevent erasure. Projects that have
joined sync or have pending edits retain the existing erasure guard.

## Offline number repair on PGlite

The core document uses the reserved owner `pstdio` and document `resource-identities`.
It syncs independently of enabled extensions and survives extension data deletion.
Each resource has one current number. Append-only history keeps every earlier number
as an alias. A merge repairs duplicates in the same durable document transaction:
sort resource IDs, keep the first, and assign each other resource a number above all
current and historical numbers for that prefix. Devices use IDs rather than clocks
to choose the keeper. Concurrent repairs merge and are repaired again if necessary.

`resources.identity` reads a current identity. `resources.findByShorthand` includes
aliases and returns current matches first. Both are scoped to the calling project,
extension and kind. The host publishes `resourceEvents.renumbered` only after the
document transaction commits. See the [SDK reference](../sdk/0002-resources.md#resource-numbers).
