# Storage and workspace APIs

Choose storage by who owns the data. The [extension API index](extension-api.md#storage-results-and-writes) covers result shapes and write rules. The public contracts are [Extension file storage](https://prompt.studio/docs/guides/extensions/extension-storage/) and [Artifact mounts and storage](https://prompt.studio/docs/references/extensions/webview-and-storage-api/#artifact-mounts-and-storage).

| Data | API |
| --- | --- |
| Small structured project data, such as a list of bookmarks | `ctx.storage.records` with declared kinds on API 0.7 |
| Large content that belongs to records, such as file bodies and images | `ctx.storage.files.put(input, scope)` with an optional resource group on API 0.7 |
| Files the extension owns in the project | `ctx.extensionFiles` or a declared artifact mount |
| Files shipped inside the extension package | `ctx.packageFiles` (read-only) |
| Project source files | `ctx.projectFiles` |
| Files of the workspace the command runs in | `ctx.workspaceFiles` |
| Host-wide values a harness keeps between calls | `ctx.state` in harness handlers |

`ctx.projectFiles`, `ctx.workspaceFiles`, and `ctx.extensionFiles` are optional. They are missing when the context has no ready workspace with file access. Check before use and return a clear error.

## Keep records small

A record is for small structured data. Large content goes in a file, and the record keeps only the file's ID or path.

On extension API 0.7, structured fields have a 256 KiB budget per record and 4 MiB per commit. The host stores collaborative text declared in `storage.kinds` in files. Verified text and attachment bytes are outside these budgets. An ordinary string still counts toward them.

The following table covers APIs 0.3 through 0.6.

| Limit | Size | What counts |
| --- | --- | --- |
| One record | 256 KiB | The UTF-8 bytes of the record's JSON: its value and its shared text, list, or map. Asset metadata does not count. |
| One commit | 4 MiB | The sum of those sizes for every record in one `records.commit` group, one collection write, or one `set`. |

The whole save fails, and nothing in it is written. The error has `code: "storage_limit_exceeded"` and names the record, its size, and the limit. SDK 0.46 exports the numbers as `storageLimits` and the check as `isStorageLimitError` from `@pstdio/sdk/extensions`. Check the installed SDK before you import them.

Move these out of records:

| Content | Store it in |
| --- | --- |
| File bodies, images, PDFs, and other attachments of an item | `ctx.storage.files.put({ name, data, mimeType })`, or the files of the item's resource scope. Keep the returned `id` in the record. |
| Long logs, transcripts, generated HTML, and exports | `ctx.extensionFiles`, or an artifact mount with `writeText` or `writeBytes` |
| Base64 data | Decode it and store the bytes as a file |

Do not split one large value across many records to fit under the limits. A set of related records may still be committed together while the group stays under 4 MiB. Import or migrate many records in several smaller commits.

## Keep harness state

Harness handlers receive `ctx.state`, scoped to the extension and the host's `PSTDIO_HOME`:

```ts
const url = await ctx.state.get<string>("serverUrl");
await ctx.state.set("serverUrl", startedUrl);
await ctx.state.delete("serverUrl");
```

Project data belongs in `ctx.storage` instead.

## Store extension-owned project files

Keep configuration, caches, drafts, prototypes, evidence, and backups under `.pstdio/extension-storage/<publisher>.<name>/`. Never create another data folder directly under `.pstdio/`, and never write runtime data into extension source folders.

Declare an artifact mount when a view needs to read the files or react to changes:

```ts
const cacheFiles = defineArtifactMount({ id: "cache", path: "cache", label: "Cache" });
```

Register it in `artifactMounts`, then use paths relative to it:

```ts
await ctx.artifacts.mount("cache").writeText("index.json", JSON.stringify(index));
```

### React to direct file edits

Agents, scripts and people can edit mount files with their own tools. Set `watch: true` so the host emits `artifactChanged(mount)` for those edits, then list that event wherever a view reads the files:

```ts
import { artifactChanged, defineArtifactMount } from "@pstdio/sdk/extensions";

export const boards = defineArtifactMount({ id: "boards", path: "boards", label: "Boards", watch: true });

// Native view body, tree or tab query: reload after your own command event and after direct edits.
// refreshEvents: [boardsChanged, artifactChanged(boards)],

// Webview: refetch after a direct edit. The listener gets no payload.
// client.events.subscribe(artifactChanged(boards), refetch);
```

Writes through `ctx.artifacts.mount(...)` do not emit this event, so keep emitting your own change event from commands. A hook on `artifactChanged(mount)` receives the changed `paths`, which can name folders and removed files. See [Watched mounts](https://prompt.studio/docs/references/extensions/artifact-mounts-and-storage/#watched-mounts).

The host watches only the project's ready, local default workspace. Give agents the absolute mount path in your extension's skill, for example `/Users/alex/project/.pstdio/extension-storage/acme.boards/boards/`. A separate worktree copy is outside the watch.

`ctx.extensionFiles` is the extension's allocated folder. Its location changed in API 0.2.0, so only use relative paths with it. A mount path cannot start with `.publishers`. The host rejects paths that escape the mount.

## Workspaces

A workspace is where sessions run. Every project has a default workspace; other workspaces come from providers such as Git worktrees or remote environments.

Resolve the workspace a command runs in with `ctx.workspaceId`:

```ts
const workspace = ctx.workspaceId ? await ctx.workspaces.get(ctx.workspaceId) : null;
```

Never parse `.pstdio/config.json`. The host owns it.

To end work in a workspace:

- `ctx.workspaces.removeWorktree(id)` frees a Git worktree and its branch but keeps the workspace record and its sessions. The host emits `worktree.removed`.
- `ctx.workspaces.delete(id)` asks the provider to clean up and removes the workspace. For a Git worktree this also discards uncommitted changes.
- On 0.43.x, `ctx.workspaces.archive(id)` is a deprecated name for `delete(id)`. It deletes the workspace; it does not keep it readable. It is removed on `main`, so do not use it.

See [Workspaces](https://prompt.studio/docs/references/cli/workspaces/) and [Projects and workspaces](https://prompt.studio/docs/guides/concepts/projects-and-workspaces/).

## Choose ordered fields, collaborative text or logs

For API 0.7, use `set` and `unset` with JSON Pointers for ordinary fields. Supply `observed: row.at` to preserve an earlier baseline. Add `conditional: true` to refuse the group on overlapping changes. Declare collaborative text on its kind and use a replacement or a text edit for that field. Keep native files under their existing owner.

The remaining guidance covers APIs 0.4 through 0.6. Extension API 0.4 changes plain record merging. Check the installed SDK and host
before using it. Plain object fields apply their changed JSON paths in relay
order; arrays and undeclared strings are whole values, including multiline text.
Use `set` and `unset` JSON Pointers for known paths, or pass `observedRevision`
with a replacement to preserve a prior read's baseline. `expectedRevision` makes
the entire group conditional; an earlier overlapping change reports `refused`
through its outcome. Use a new operation ID to express a new choice.

Declare collaborative fields in `storage.records.text` by record prefix and
JSON Pointer, then use `storage.text(recordId, field).edit` or a grouped record
text edit. Real editable files keep their native text owner. Declare append-only
histories in `storage.logs`; `storage.log(name)` supports append, bounded reads
and cancellable follow. Device logs have independent writers; `keep.days`
filters expired entries before downloading payloads. Preserve the existing
record/group size limits. See [storage](https://prompt.studio/docs/references/sdk/storage/)
and [append-only logs](https://prompt.studio/docs/references/sdk/append-only-logs/).
