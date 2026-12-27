# Allocated extension files

Extension files belong to their full publisher and name. Use the context file methods so the host can preserve ownership during upgrades.

## Full extension IDs

Since 0.46.0, Prompt Studio keeps allocated files and artifact mounts at
`.pstdio/extension-storage/<publisher>.<name>/`.
For example, Planner tickets live in
`.pstdio/extension-storage/pstdio.planner/tickets/` instead of
`.pstdio/extension-storage/pstdio-planner/tickets/`.

The upgrade to 0.46.0 started every device with an empty database and did not move
project files. Each extension starts fresh in its full-ID folder. Earlier `<name>/` and
`.publishers/<publisher>/` folders stay on disk untouched, and the host no longer
reads them. To keep earlier files, move them into the full-ID folder by hand. A
name-only path passed to `ctx.projectFiles` is an ordinary project path. It does
not point to the full-ID folder.

Windows reserves device names even before a dot. A publisher such as
`con.notes` uses the portable directory `_con.notes`. Let the host return
paths instead of constructing them.

## Earlier API 0.2 migration

Extension API 0.2 moves the documented `ctx.extensionFiles` root from
`.pstdio/ext/<publisher>.<name>/` to
`.pstdio/extension-storage/<package-name>/.publishers/<publisher>/`.
Publishers with the same package name keep separate files and ignore rules, including
after disable, reload, and uninstall. The relative file methods stay unchanged.
This is a breaking filesystem layout change.

API 0.2 shipped in 0.44.0, and 0.46.0 replaced this layout with the full-ID folders above. Read this section only if you still have files from a release before 0.46.0. See [App, SDK, and extension API versions](../../references/extensions/0014-api-versioning.md#app-sdk-and-extension-api-versions).

Declared artifact mounts keep their existing paths under the package-name root.
They cannot start with the reserved `.publishers` segment, including case variants.
Rename any existing mount that uses that segment before upgrading.

Update an extension's `engines.pstdio` declaration after checking its file paths.
An extension that works on both API lines can declare `^0.1.0 || ^0.2.0`.

## Move existing files

Stop commands that write extension files. Create
`.pstdio/extension-storage/<package-name>/.publishers/<publisher>/`, then move the contents of the old
`.pstdio/ext/<publisher>.<name>/` directory there. If the destination already exists,
compare and merge files without overwriting either copy. Preserve unsaved data.

Update scripts and saved file links that use the old absolute location. The new host
reads and writes only the new root. Package source files stay in their source or
installation directories. Deliberate project outputs, such as icon fonts, stay at
their configured project paths.

*Updated at: 2026-12-27*
