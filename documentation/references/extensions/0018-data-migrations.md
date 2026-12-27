# Data migrations

Extensions own the versions and transformations of their stored data. Core provides these public helpers on `ctx.storage`.

## Run a migration

```ts
await ctx.storage.migrate(2, async (previousVersion, migration) => {
  if (previousVersion < 1) {
    await migration.moveCollection("notes", { keyPrefix: "note:" });
  }
  if (previousVersion < 2) {
    // Transform this extension's version-one records here.
  }
});
```

The version must be a positive safe integer. Each extension instance and storage scope has its own checkpoint. Concurrent calls serialize. An equal version skips the callback; a newer stored version reports an error instead of running older code. Only a successful callback advances the checkpoint.

Call the helper before accessing the extension's data. Use the same migration entry point from each command or hook that needs that data. Other extensions and core navigation remain available.

The helper does not roll back callback writes. Make each step safe to retry and preserve newer user data with conditional creation. Do not call `migrate` recursively on the same storage scope.

The callback also receives `migration` as its second argument. Use
`migration.id(sourceKey)` for records created by a migration. It derives the ID
from the extension, workbench, storage scope, target version and stable key, so
two devices and failed retries create the same records. Existing one-argument
callbacks keep working. `storage.ids.create()` always returns a random ID.
Pass an optional prefix, such as `migration.id(sourceKey, "nt")`, for a lossless
22-character Base62 body. Keep that prefix choice fixed across devices and retries;
changing it changes the record ID. Migration IDs hash stable inputs without using
the current time and do not sort by creation time. Existing record IDs stay unchanged.

See the
[ID and ordering guide](../../guides/sdk/0003-storage.md#create-records-and-arrange-items).

## Move a collection to records

`migration.moveCollection(name, { keyPrefix })` moves every item of the deprecated
`ctx.storage.collection(name)` in the migrating scope to `records.id(keyPrefix + itemId)`.
It returns `{ moved }` and is valid only while the `migrate` callback runs. The key prefix must end
with a delimiter such as `:`, so it cannot match unrelated keys.

```ts
await ctx.storage.migrate(3, async (previousVersion, migration) => {
  if (previousVersion < 3) await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
});
```

- **Value.** The item value becomes the record value. The `{ value, sortOrder }` envelope is
  removed and `sortOrder` is dropped, so keep ordering in a field such as a position.
- **Text.** Text history and native text bindings move with each item. An editor that is open
  during the move keeps saving to the moved record, and a `{ kind: "record" }` declaration of
  the same field opens the same text document.
- **Old-format calls.** `collection(name)` keeps working after the move: moved and new items are
  read and written at their records. A device that saved an old-format change before it learned
  about the move saves the change again on the moved record once relay order refuses it, unless
  the record was edited after the move; the newer edit wins. Items such a device created in the
  old format are moved when they sync.
- **Retries and conflicts.** Items already moved are skipped, so a failed run can retry. A
  record already at a target address fails the move before anything moves and names the item.
  A move that missed a concurrent edit is refused in relay order and runs again with the edit
  when it syncs. If a record was written at its target address meanwhile, the item stays in the
  collection.
- **Indexes.** Switch the collection's index declarations from `collection` to `keyPrefix` in
  the same release. See [storage indexes](../sdk/0004-storage.md).
- **Recovery.** Restoring a recovery point from before the move brings back the collection items
  and the earlier migration version, so the move runs again.

Collection attachments keep their item ID and stay readable through
`collection(name).attachments(itemId)`. This method requires extension API 0.5.0.

`ctx.storage.readLegacy` always returns `undefined`. Do not use it in new code.

## Test migration code

`createMemoryStorage` from `@pstdio/sdk/testing` implements scope-local migration versions. Test the first run, a retry after a partial write, keeping newer data, and repeated calls.

See [ADR 0077](../../adrs/0077-extension-owned-data-migrations.md) for storage ownership and retention.

*Updated at: 2026-12-27*
