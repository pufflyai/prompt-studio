# Files, workspaces, and account

Commands and views reach files, workspaces, and the Cloud account through typed services on their context.

## Workspace files and context

Command context resolves the selected project/workspace and exposes typed services. `ctx.projectFiles` addresses the project's default folder; `ctx.workspaceFiles` addresses the invocation workspace. Use `ctx.workspaces.getDefault()` when the operation explicitly needs the default workspace. Remote file access must follow the provider's declared capabilities instead of assuming a local path.

The [context types](../../../packages/pst-api-contracts/src/extension-kernel/types/context.ts) define the complete project, workspace, session, file, command, event, notification, activity, storage, automation, connection, and process APIs. The [SDK package guide](../../../packages/sdk/README.md) shows file scopes and authoring boundaries.

### File access

`ctx.projectFiles`, `ctx.workspaceFiles`, and `ctx.extensionFiles` are file mounts (`ArtifactMount`). Paths are relative to the mount root and cannot leave it. `ctx.packageFiles` is a read-only mount of the installed package.

| Method | What it does |
| --- | --- |
| `exists(path)` | Returns whether a file or folder exists. |
| `readText(path)`, `readBytes(path)` | Reads a file as UTF-8 text or as bytes. |
| `writeText(path, value)`, `writeBytes(path, value)` | Creates or replaces a file. Not on `ctx.packageFiles`. |
| `updateText(path, value)` | Replaces only an existing file. It fails when the file is missing and never recreates a deleted file. Not on `ctx.packageFiles`. |
| `list(pattern?)` | Lists files in all subfolders, optionally filtered by a glob pattern. |
| `listDirs(path?)` | Lists the folders directly inside `path`, or inside the root. |
| `delete(path)` | Deletes a file, or a folder with its contents. Not on `ctx.packageFiles`. |

- `ctx.projectFiles.exists`, `readText`, `writeText`, `updateText`, `readBytes`, `writeBytes`, `list`, `listDirs`, and `delete` act on the project's default folder.
- `ctx.workspaceFiles.exists`, `readText`, `writeText`, `updateText`, `readBytes`, `writeBytes`, `list`, `listDirs`, and `delete` act on the invocation workspace. `ctx.workspaceFiles.syncDir` is described below.
- `ctx.packageFiles.exists`, `readText`, `readBytes`, `list`, and `listDirs` read the installed extension package.
- `ctx.extensionFiles.exists`, `readText`, `writeText`, `updateText`, `readBytes`, `writeBytes`, `list`, `listDirs`, and `delete` act on the extension's allocated folder. See [Webviews and storage](0005-webview-and-storage-api.md#package-assets) for its location in each release.

`ctx.files` works with project files by file ID, such as uploaded attachments. `ctx.files.readText(fileId)` reads one. `ctx.files.writeText(fileId, value)` replaces the content of an existing file in this project. `ctx.files.createText({ name, content, metadata? })` creates a text file and returns `{ id }`. `ctx.files.delete(fileId)` deletes one.

### Other context services

These methods are also on the command context:

| Method | What it does |
| --- | --- |
| `ctx.resources.allocate({ kind })` | Allocates the next short ID for a resource kind that declares a `prefix`, such as `PS-12`. Returns `{ id, shorthand }`. The `WS` prefix is reserved for workspaces. |
| `ctx.sessions.addAnchors(sessionId, anchors)` | Links a session to resources. |
| `ctx.sessions.removeAnchors(sessionId, refs)` | Removes those links. |
| `ctx.workspaces.get(id)` | Returns a workspace in this project, or `null`. |
| `ctx.workspaces.rename(id, { name })` | Renames a local workspace record in this project. Its ID, shorthand and path stay the same. Default workspace names cannot change. |
| `ctx.workspaces.listFiles(id, { path?, query?, limit? })` | Lists direct children, or finds entries recursively when `query` is supplied. The default and maximum limit is 500; `truncated` reports more matches. |
| `ctx.workspaces.readFile(id, path)` | Reads supported text, an image preview or read-only MP4 metadata. Binary previews use `encoding: "base64"`. Only images include a `data_url`. `editable` reflects both the format and the provider's file permissions. |
| `ctx.workspaces.createDirectory(id, path)` / `createFile(id, path, { content })` | Creates a folder or text file without replacing an existing entry. |
| `ctx.workspaces.writeFile(id, path, { content })` | Saves an existing supported text file; missing files are not recreated. |
| `ctx.workspaces.moveEntry(id, path, destinationPath)` / `deleteEntry(id, path)` | Moves, renames or deletes an entry inside the workspace. An already existing destination is rejected before the move. |
| `ctx.workspaces.diffFiles(id, mode)` | Returns lightweight changed-file metadata and counts without file bodies. |
| `ctx.workspaces.diffFile(id, mode, path)` | Loads one changed file body, or `null` when the file has no change in this comparison. |
| `ctx.workspaces.diffSummary(id, mode)` | Returns additions, deletions and changed-file count. |
| `ctx.workspaces.addAnchors(workspaceId, anchors)` | Links a workspace to resources. |
| `ctx.workspaces.removeAnchors(workspaceId, refs)` | Removes those links. |
| `ctx.workspaces.resolve(id)` | Returns the provider state, execution kind, execution target, capabilities, and any provider error. |
| `ctx.workspaces.cancel(id)` | Cancels a workspace that is still being created and returns it. A workspace in any other state is returned unchanged. |
| `ctx.net.findFreePort({ host? })` | Returns a free TCP port on `host`, `127.0.0.1` by default. |
| `ctx.connections.stream(connectionId, request)` | Sends a request through a named connection and yields `response`, `data`, and `end` events. See [Named connections](0033-connections.md#named-connections). |
| `ctx.logger.info`, `ctx.logger.warn`, `ctx.logger.error` | Write `(message, metadata?)` to the runtime log with event `extension.log`. The default log level, `error`, drops `info` and `warn`. |
| `ctx.settings.set(key, value, { expectedValue })` | Saves only if the stored JSON value still matches the expected value. An unset key uses its declared default. A conflict rejects the command so the editor can reload. |
| `ctx.settings.delete(key)` | Removes the stored value of a setting. |

The workspace file and diff methods in the table need extension API 0.4.0 or later.
They use the command's project and cancellation scope. File operations require a ready local file target and enforce the provider's
read/write capabilities, path containment and Git metadata restrictions. They do
not forward operations to another device's private history. Use the existing
project/workspace file mounts when resolving a native text source.

Diff operations require a ready local provider with `diff` enabled. The mode is
`"current"` for uncommitted changes against HEAD or `"fork_point"` for all changes
since branch creation. Git comparisons use the provider's worktree root, including
when execution starts in a subfolder. Invalid, missing or unavailable workspace
targets reject; `diffFile` returns `null` only for an unchanged or missing diff
entry. Moves use the existing host rename operation; a concurrent writer changing
the destination is not an exclusive transaction. Working-tree symlink bodies show the target text without reading the target file.

`ctx.resources.allocate({ kind, idPrefix: "tk" })` opts into a compact,
case-sensitive ID while keeping the human shorthand unchanged. It shares the core generator with
`ctx.storage.ids.create("tk")`; omitting `idPrefix` keeps UUID output. See
[Resource identities](../sdk/0002-resources.md#resource-identities).

### Cloud account and sync status

`ctx.account.status().loginAttempt` and the webview account client expose
the native device owner's latest sign-in request ID and `pending`, `complete` or
`failed` status. No URL or credential is included. Listen to `accountEvents.changed`
for start, completion, cancellation and expiry. A new sign-in replaces and drains
the previous pending callback; sign-out closes it too. Different projects and
extension copies observe the same operation. Do not persist another sign-in request
in extension settings.

`ctx.account` reads this device's Cloud account, the account's devices, and each project's sync status. The native host owns the device credential; extensions never see it. Methods that take a `projectId` use the current project when it is omitted.

| Method | What it does |
| --- | --- |
| `ctx.account.status()` | Returns `{ login, cloudProjects, cloudProjectsLoaded, features, signInRequired? }`. `login` is `null` when this device is signed out; otherwise it has the account and device IDs, the service addresses, and a verified `email` when available. `cloudProjectsLoaded` stays `false` until the account service answered for this login. `signInRequired` is true after this device credential was rejected. |
| `ctx.account.login(managerOrigin?, provider?)` | Starts a native browser sign-in with the first enabled provider in Google, Microsoft, GitHub order. Pass `"google"`, `"microsoft"` or `"github"` to select one. GitHub requires Prompt Studio and SDK 0.54.0 or later. Uses the configured account service unless given an explicit address and returns `{ id, url }`. Open `url` in a browser on the computer that runs Prompt Studio. |
| `ctx.account.loginStatus(id)` | Returns `pending`, `complete`, or `failed`. |
| `ctx.account.cancelLogin(id)` | Cancels a pending sign-in and returns `failed`. A sign-in that already finished returns `complete`. |
| `ctx.account.logout()` | Signs this device out and keeps local data. Returns `{ removed }`; `removed` is `false` when the account service could not be reached. |
| `ctx.account.devices()` | Lists the account's devices with `name`, `platform`, `lastSeenAt`, `online`, and `current` for this device. |
| `ctx.account.renameDevice(id, name)` | Renames a device. |
| `ctx.account.removeDevice(id)` | Stops a device from renewing Cloud access. Removing the current device signs it out. |
| `ctx.account.projectSyncStatus(projectId?)` | Returns `{ state, offlineReady, pendingItems?, download?, sources?, away?, replaced? }` for a project. |
| `ctx.account.retryProjectSyncSource(sourceId, projectId?)` | Cancels and drains one source, then retries it without restarting other sources. |
| `ctx.account.syncProject(projectId?)` | Syncs the project on every device of the account that has it. |
| `ctx.account.stopProjectSync(projectId?)` | Makes the project local on every device. |
| `ctx.account.moveProject({ teamAccountId }, projectId?)` | Puts the project in a team that the person owns. Without `teamAccountId` it returns to the person's own devices. A local project starts syncing. Returns `{ state }`, `moved` or `moving`. See [Move a project](#move-a-project). |
| `ctx.account.resolveReturnedChanges(action, projectId?)` | `apply` uploads changes held for review on this device, `discard` drops them and takes Cloud's copy, `dismiss` clears the replaced-changes list in `projectSyncStatus().replaced`. |

### Move a project

`ctx.account.moveProject` keeps the project's ID, history, files and agent sessions. Personal data stays private to each person. The person's other devices follow without any action, also when they were offline during the move.

`moving` means that Cloud has not finished yet. Work continues, and the host follows the project when Cloud is done. Call the method again to read the current state. The call fails when the person does not own both places, or when the team has no Cloud access.

`ctx.account.createTeam(name, expected?, { membersOpenAllProjects: true })` creates a team in which every member can open every project. In other teams the owner chooses who can open each project.

`moveProject` and the third argument of `createTeam` need a host and SDK that include them. Hosts of the same API version from before this change lack them.

### Sync status

`state` is one of these values. The host derives it on each read from the local documents, the record assets and the relay connections. It never stores a second status.

| `state` | Meaning |
| --- | --- |
| `local` | The project does not sync. |
| `waiting-to-sync` | Saved local changes have not reached Cloud yet, or a sync run is still working. |
| `synced` | Every known document and required file is on this device, and saved changes have reached Cloud. |
| `offline` | The Cloud connection is lost, or the account service has not confirmed which projects sync. Work continues locally. |
| `first-download-incomplete` | The first download since the relay connection started has not finished, so some documents or files may not be on this device yet. |
| `needs-attention` | Some encrypted data could not be read or a source requires manual attention. Healthy sources continue. |

`offlineReady` is `true` only when every known document and required file was verified on this device. The host never reports `synced` or `offlineReady` while content is missing. An incomplete first download stays `first-download-incomplete` when the connection drops. Later downloads, such as catching up after a reconnect, report `waiting-to-sync` with `offlineReady` set to `false` until they finish. The first download starts again when the runtime restarts or a project starts syncing again.

Stopping and restarting sync are account-wide. Stopping keeps the project keys, the encrypted Cloud data, and each device's local copy. Edits made on several devices while the project is local merge when it syncs again.

`pendingItems` counts distinct sync documents with unacknowledged local changes. Each owner metadata document, text document, and record stream is one item. This includes core project info and resource numbers, extension publications, automations, enabled extensions, and personal history with its shared references and transcripts. Several record edits in one stream count as one item, not one item per record. A retry does not add another item. The count is absent while an owner or its directory is not known, including personal changes awaiting capture by the sync worker. It can be zero while the transport finishes a sync pass.

`download` reports `{ completed, total }` in the same document units. A document counts as completed only after its required files are verified too. `total` is `null` while any owner directory is unknown. Once known, `Math.floor(100 * completed / total)` gives the percentage for a nonzero total. Newly discovered documents can increase the total, and reconnects can restart verification. This is verified-document progress, not bytes transferred. The fields are optional additions to API 0.3.1; older hosts omit them. Status reads use document revision metadata and indexed outbox presence, without loading owner or record content or listing every record.

Listen to `accountEvents.projectSyncChanged` from `@pstdio/sdk/extensions` for changes. The host sends it for one project only when any derived status field changes, including progress while the state stays the same. Read the status once when the extension starts; the first value is not announced. The payload contains `projectId` and the status fields. Webviews receive only the event ID, so read the status again.

`sources` adds independent source IDs, display names, connection and busy flags,
the real pending `phase`, `phaseStartedAt`, `lastProgressAt`, completed document counts,
and recent `files`. `startedAt` and `completedAt` retain elapsed time after a pass.
Files expose available metadata names, direction, queued/active/completed/failed status,
original `byteLength` and encrypted `completedBytes`/`totalBytes`. Internal records have
no invented file names. Recent terminal file entries are bounded to 50 per source;
active and queued entries are retained. This is transient local activity, not a durable history.
Retryable request failures appear in each source's `error`; they do not replace the
aggregate initial-download or connection state.

When `canRetry` is true, call `retryProjectSyncSource(source.id, projectId)` to cancel
that source and await its running work before retry. Durable cursors, operation IDs,
local edits and staged file bytes are preserved. No shared socket is restarted.
The webview operation uses `account.manage`. HTTP clients use
`POST /v1/account/projects/{id}/sync/sources/{sourceId}/retry`, or
`client.account.retryProjectSyncSource(projectId, sourceId)`. Unknown sources fail.
These additive API 0.4.1 changes require a matching published SDK and host.

`signInRequired` distinguishes a rejected device credential from an ordinary sign-out. It survives a host restart and clears after successful sign-in or explicit sign-out. Network loss, scheduled relay-token renewal, a removed project, and lack of early access do not set it. Local project data stays on this device. Listen to `accountEvents.changed` for changes to the public account status, even when project sync state stays the same. Its payload is `AccountStatus`; webviews receive the event ID and read `account.status()` again. Read once on startup because the first value is not announced.

Account service failures reach the extension as a generic message, so private service details stay in the host. Device presence comes from the account service: a signed-in runtime sends a heartbeat every 15 seconds, and `online` means the service heard from the device within the last 45 seconds.

### Agent skill folders

Harness extensions call `ctx.workspaceFiles.syncDir(dir, files)` during workspace setup to copy the skill catalog into an agent folder such as `.claude/skills`. The host records each file it writes, with a hash of its content, outside the workspace. A later sync updates or removes a file only while it still has the recorded content. It adopts an existing file that already has the wanted content. It keeps a file it did not write or that someone edited, and logs a warning with event `extension.workspace_sync.kept_file`. The host log (`logs.jsonl` in the Prompt Studio home folder) records warnings when `PSTDIO_LOG_LEVEL` is `warn`, `info`, or `debug`. The default level, `error`, does not. Deleting a kept file lets the next sync write the current version. `syncDir` does not report kept files to the extension.

## Workspace Cleanup

Session readers return `ExtensionSession`: `workspaceId`, `lastSelectedModel`, `originalSessionId`,
`createdAt`, `updatedAt`, `lastRequestStarted` and `lastRequestEnded` use camelCase.
`cwd` is the execution directory or null. `get` also returns `lastExit`.
Usage totals use `inputTokens`, `outputTokens`, `cacheReadTokens` and `cacheWriteTokens`.
The SDK client returns the same fields. The snake-case fields are deprecated.

Workspace readers return `ExtensionWorkspace` with `projectId`, `shorthand`, `rootPath`,
`providerId`, `providerState`, `executionKind`, `displayPath`, `capabilities`, `isDefault`,
`setupError`, `createdAt` and `updatedAt`. Create one with
`ctx.workspaces.create({ providerId: "pstdio.worktree", shorthandBase: "WS", params: { base: "main" } })`.
Creation may attach anchors; read existing links through `ctx.resources`.

`ctx.workspaces.removeWorktree(id)` removes the local worktree and branch but preserves the workspace record. `ctx.workspaces.delete(id)` performs the full provider cleanup and deletes the workspace. Both operations emit `worktree.removed` when they remove a local worktree.

## Local workspace providers

These callbacks need extension API 0.4.0 or later.

`defineWorkspaceType` accepts an optional `discover(ctx)` callback. Return
`{ params }` to supply this project's current creation fields, choices and
defaults. Return `null` when the provider is unavailable. Omit the callback to
keep the static `params` schema; omit `params` from a discovery result to reuse
that schema. Discovery runs when providers are listed and before a new create is accepted.
The host persists validated parameters before allocation; accepted operations
replay those parameters without rediscovering choices or applying new defaults. Do not cache project-dependent choices in module state.
A failed discovery hides that provider from the current list and logs the error;
other providers remain available. Creation validates the discovered schema and
providers must still enforce their own resource ownership rules. Command-backed
choice references are qualified to the provider and checked against installed
commands, sibling fields and dependency cycles, just like static schemas.

Use optional `validateParams(ctx, params)` for provider-specific checks, such as
whether a revision exists. It receives schema-validated values with defaults
applied. Throw a useful error to reject creation before the host saves a workspace.
It runs in project context, without an allocated workspace directory. Keep it
read-only; allocate resources in `create` after the host owns their identity.
This preflight runs only before initial allocation. `create` and `resolve` must
still check backing-resource invariants when the environment changes afterward.

The default Workspaces extension uses these public provider callbacks and
`ctx.process` for Git operations. The host's existing `pstdio.worktree` identity
routes to its installed workspace type, including stored legacy references.
Backing references remain provider-owned JSON. Disabling the extension retains
the workspace and files; enabling it again resolves that same reference. Core
continues to protect the default folder and cancel sessions before deletion.

During workspace-bound provider callbacks, the optional `ctx.localDirectory()`
allocates or reopens a host-managed local directory owned by that provider,
project and workspace. It is available before the workspace is ready and returns
`{ path, files, remove }`. `files` is an `ArtifactMount`; use `path` as the explicit
`cwd` for a local process. The same workspace reopens the same directory after a
restart. `remove()` deletes that directory, retaining the workspace record and
history. The host rejects default workspaces, another provider's or project's
workspace, and paths resolving outside the workspace's own managed directory.
The method is absent in project-only discovery and ordinary command contexts.
It needs API 0.4.0 or later.

Provider callbacks use invocation-owned process and file APIs. A ready local
workspace remains the default process directory. Preparation and cleanup can run
before target readiness, using the project's default local folder as the process
directory, or the owned managed directory when no local project folder exists.
An explicit `cwd` can select either source or destination. Ordinary commands
retain their ready-local-target checks. Await every process and file operation:
the host stops running child processes when a provider callback ends, is
cancelled, or exceeds its existing 30-second operation limit. Retained directory
handles reject operations after the callback ends. Explicit `spawnDetached`
continues to mean an independently running process.

Providers supporting guarded checkout cleanup after a verified merge can implement
`removeMergedCheckout(ctx, input)`. Use the recorded provider reference to identify
the checkout. Call `input.authorizeRemoval()` immediately before non-forced removal.
The result distinguishes an existing checkout, with approved generated paths,
from a retry after the directory was removed. A retry may clear the backing
registration for that exact checkout. After the host archives the workspace,
`removeMergedSource(ctx, input)` runs in project context and can remove the
recorded source branch. Check that the source revision is unchanged and the
target still contains the merge before updating refs. For these callbacks,
provider processes use the same Git configuration files as the host. The host
retains the backing when command-scoped Git settings prevent delegation.
Verified merge cleanup waits for Git to finish, including its ref hooks. Providers can
continue to use ordinary `delete` independently of these optional callbacks.

## Project extension management

These methods need extension API 0.4.0 or later.

`ctx.extensions.list()` returns the invoking project's installed instances, including disabled ones, and the configured catalog with resolved icons. On hosts implementing registry discovery, use `ctx.extensions.list({ registryOrigins: true })` to include every publisher's PSX tools and registry origins. Calls without this option retain the older Git-origin response shape.

`ctx.extensions.install(installNames)` accepts catalog extensions for the invoking project and returns once the selection is saved, without waiting for installation. It also accepts published full IDs such as `alice.notes` without a compiled catalog entry. It validates every name before saving any selection and rejects the whole call if any selection cannot resolve. The host installs each source once, reuses an installed source, enables it only in this project, and provisions the project's workspaces when the extension needs it. Other projects keep their own choices.

Installation continues in the background and survives a runtime restart. Selecting an extension again while it is pending has no effect. Selecting it again after it finished re-enables it in this project; after it failed, it runs again. Restarting the runtime does not replay finished work or retry failures on its own. Use `ctx.extensions.list()` to see which extensions the project has enabled.

The call takes no project argument. Older hosts omit `ctx.extensions`; extensions that need it declare API 0.4.0 or later.

*Updated at: 2026-12-27*
