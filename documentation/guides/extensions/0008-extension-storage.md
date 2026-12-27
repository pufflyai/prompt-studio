# Extension file storage

All extension-owned project files belong in `.pstdio/extension-storage/<publisher>.<name>/`.
This includes configuration, caches, drafts, prototypes, screenshots, ticket checkouts,
report checkouts, and migration backups. Keep this directory out of Git unless the
project deliberately tracks a specific extension's files.

Use `ctx.extensionFiles` for allocated extension files. Use declared artifact mounts
for view access and change events. Both stay inside the full-ID directory, so
publishers with the same package name keep separate data.

Windows reserves some names, even before a dot. A publisher such as `con.notes`
uses the folder `_con.notes`. Let the host return paths instead of building them.

Use `ctx.storage.records` for shared structured project data. Keep the revision a
caller read and save related records with one grouped commit. Use
`ctx.storage.assets` for immutable referenced bytes. Read the
[save workflow](../sdk/0003-storage.md) and
[storage API](../../references/sdk/0004-storage.md) for details.

Implementation agents must preserve the caller's original revisions. Return the
save outcome to the command caller and retain conflicts for an explicit decision.
Retry only the identical storage request after an uncertain result. Never replay a
whole command that may have started work or changed an external service. Keep local
files, conversations, process state, and caches with their environment owner.

Extension source stays in `.pstdio/extensions/` for repo extensions or in the installed
extension package. Files an extension deliberately edits as project source, such as
icon fonts under `packages/ui/public/font/`, stay at their configured project paths.
The extension's settings and temporary files still belong in extension storage.

## Files that stay on each device

Artifact mounts never sync `node_modules` or `.git` folders, or `.DS_Store` and `Thumbs.db` files, in any letter case. Writing a path through one of them throws an error that says it does not sync, and listings skip them. When sync removes a synced folder, because it was deleted here or on another device or replaced by a file, its `node_modules`, `.DS_Store` and `Thumbs.db` go with it, including anything inside them. A `.git` folder directly in it is never deleted: the folder moves to `.publishers/pstdio-shared-files/kept/<time>-<folder name>-<random>` (the folder name is cut to 30 characters) in the extension's storage folder, the move and the original path are logged, and the copy stays until you delete it. Sync never touches `.publishers`. If another program holds the folder open, such as a terminal inside it, Windows refuses the move: deleting and listing that mount fail until the program lets go, and the next sync then finishes the move.

## Drafts, prototypes, and published artifacts

A prototype is a working draft, often an HTML page with TypeScript build sources and
screenshots. It has no separate storage system. Keep artifact drafts and prototypes in
`.pstdio/extension-storage/pstdio.artifacts/drafts/<name>/`.

Publishing through `pst pstdio.artifacts publish` saves a snapshot under the Pages
extension's storage. The source draft can stay beside it for later edits. Keep the
published URL and pass it when publishing a new revision.

Use the absolute `path` and `filesPath` returned by ticket and report commands. Put
implementation and review evidence in report files. Do not invent another top-level
`.pstdio/artifacts/`, `.pstdio/prototypes/`, or extension-specific data folder.

*Updated at: 2026-12-27*
